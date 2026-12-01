import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Invoice, Member, Membership, Plan, Prisma } from '@fitflow/db';
import {
  financialYear,
  formatINR,
  fromDateOnly,
  invoiceNumber,
  membershipChargeLines,
  taxLines,
  toDateOnly,
  type InvoiceCancel,
  type InvoiceDto,
  type InvoiceListQuery,
  type InvoiceSummaryDto,
  type Paginated,
  type PaymentCreate,
} from '@fitflow/shared';
import { AuditService } from '../audit/audit.service';
import { fieldError } from '../common/zod';
import { TenantDbService } from '../prisma/tenant-db.service';
import { INVOICE_DETAILS, toInvoiceDto, toInvoiceSummary } from './invoice.mapper';

type Tx = Prisma.TransactionClient;

/**
 * GST invoices and payments. Invoices are issued by the membership sale (same transaction),
 * numbered without gaps per financial year, and never deleted: an unpaid one can be cancelled.
 */
@Injectable()
export class InvoicesService {
  constructor(
    private readonly db: TenantDbService,
    private readonly audit: AuditService,
  ) {}

  async list(query: InvoiceListQuery): Promise<Paginated<InvoiceSummaryDto>> {
    const where: Prisma.InvoiceWhereInput = {
      ...(query.memberId && { memberId: query.memberId }),
      ...(query.status === 'DUE'
        ? { status: { in: ['UNPAID', 'PARTLY_PAID'] } }
        : query.status && { status: query.status }),
    };
    const [rows, total] = await Promise.all([
      this.db.client.invoice.findMany({
        where,
        orderBy: [{ issueDate: 'desc' }, { createdAt: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.db.client.invoice.count({ where }),
    ]);
    return { items: rows.map(toInvoiceSummary), page: query.page, pageSize: query.pageSize, total };
  }

  async get(id: string): Promise<InvoiceDto> {
    const invoice = await this.db.client.invoice.findFirst({
      where: { id },
      include: INVOICE_DETAILS,
    });
    if (!invoice) throw new NotFoundException('Invoice not found');
    return toInvoiceDto(invoice);
  }

  async recordPayment(id: string, input: PaymentCreate): Promise<InvoiceDto> {
    const gymId = this.db.gymId;
    const today = await this.db.today();
    await this.db.transaction(async (tx) => {
      const invoice = await lockInvoice(tx, id, gymId);
      await this.addPayment(tx, invoice, input, today, 'amountPaise');
    });
    return this.get(id);
  }

  async cancel(id: string, input: InvoiceCancel): Promise<InvoiceDto> {
    const gymId = this.db.gymId;
    await this.db.transaction((tx) => this.cancelInTx(tx, id, gymId, input.reason));
    return this.get(id);
  }

  /**
   * Only an invoice with no payments can be cancelled; its number stays used. Runs inside
   * the caller's transaction (also used when a membership is cancelled).
   */
  async cancelInTx(tx: Tx, id: string, gymId: string, reason: string): Promise<void> {
    const before = await lockInvoice(tx, id, gymId);
    if (before.status === 'CANCELLED') throw new ConflictException('Already cancelled');
    if (before.paidPaise > 0) {
      throw new ConflictException('This invoice has payments, so it cannot be cancelled');
    }
    const after = await tx.invoice.update({
      where: { id, gymId },
      data: { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: reason },
    });
    await this.audit.record(
      { action: 'cancel', entity: 'Invoice', entityId: id, before, after },
      tx,
    );
  }

  /**
   * Issues the invoice for a membership sale, inside the sale's transaction. The gym row is
   * locked to take the next number, so numbers have no gaps (a failed sale rolls it back)
   * and no repeats (concurrent sales wait for each other).
   */
  async issueForMembership(
    tx: Tx,
    sale: {
      today: string;
      member: Pick<Member, 'id' | 'firstName' | 'lastName' | 'phone' | 'address'>;
      membership: Membership;
      plan: Plan;
    },
  ): Promise<Invoice> {
    const { today, member, membership, plan } = sale;
    const gymId = membership.gymId;
    // NO KEY UPDATE, not UPDATE: the sale's inserts hold FK key-share locks on this row, and
    // FOR UPDATE would deadlock two parallel sales against each other.
    await tx.$executeRaw`SELECT 1 FROM "Gym" WHERE "id" = ${gymId} FOR NO KEY UPDATE`;
    const gym = await tx.gym.findUniqueOrThrow({ where: { id: gymId } });

    const fy = financialYear(today);
    const sequence = gym.invoiceFy === fy ? gym.nextInvoiceNumber : 1;
    await tx.gym.update({
      where: { id: gymId },
      data: { invoiceFy: fy, nextInvoiceNumber: sequence + 1 },
    });

    // Gym services are taxed where they are performed (the gym), so always intra-state.
    const totals = taxLines(
      membershipChargeLines(plan, membership.discountPaise, membership.joiningFeePaise > 0),
      gym.gstin ? 'intra' : 'none',
    );
    const invoice = await tx.invoice.create({
      data: {
        gymId,
        memberId: member.id,
        membershipId: membership.id,
        number: invoiceNumber(gym.invoicePrefix, fy, sequence),
        financialYear: fy,
        issueDate: fromDateOnly(today),
        status: totals.totalPaise === 0 ? 'PAID' : 'UNPAID',
        gstRegistered: !!gym.gstin,
        sellerName: gym.legalName ?? gym.name,
        sellerGstin: gym.gstin,
        sellerAddress:
          [gym.address, gym.city, gym.state, gym.pincode].filter(Boolean).join(', ') || null,
        placeOfSupply: gym.gstStateCode ?? gym.gstin?.slice(0, 2) ?? null,
        buyerName: [member.firstName, member.lastName].filter(Boolean).join(' '),
        buyerPhone: member.phone,
        buyerAddress: member.address,
        taxablePaise: totals.taxablePaise,
        cgstPaise: totals.cgstPaise,
        sgstPaise: totals.sgstPaise,
        igstPaise: totals.igstPaise,
        totalPaise: totals.totalPaise,
        items: { create: totals.lines.map((line) => ({ ...line, gymId })) },
      },
    });
    await this.audit.record(
      { action: 'create', entity: 'Invoice', entityId: invoice.id, after: invoice },
      tx,
    );
    return invoice;
  }

  /**
   * Records money against an invoice the caller has already locked. `field` is where a
   * validation error is shown ("amountPaise" here, "payment.amountPaise" on a sale).
   */
  async addPayment(
    tx: Tx,
    invoice: Invoice,
    input: Omit<PaymentCreate, 'paidOn'> & { paidOn?: string },
    today: string,
    field: string,
  ): Promise<void> {
    if (invoice.status === 'CANCELLED') throw new ConflictException('This invoice is cancelled');
    const due = invoice.totalPaise - invoice.paidPaise;
    if (due <= 0) throw new ConflictException('This invoice is already paid');
    if (input.amountPaise > due) throw fieldError(field, `Only ${formatINR(due)} is due`);
    const paidOn = input.paidOn ?? today;
    if (paidOn > today) throw fieldError('paidOn', 'A payment cannot be in the future');
    if (paidOn < toDateOnly(invoice.issueDate)) {
      throw fieldError('paidOn', 'A payment cannot be before the invoice date');
    }

    const payment = await tx.payment.create({
      data: {
        gymId: invoice.gymId,
        invoiceId: invoice.id,
        memberId: invoice.memberId,
        amountPaise: input.amountPaise,
        mode: input.mode,
        reference: input.reference,
        paidOn: fromDateOnly(paidOn),
      },
    });
    const paidPaise = invoice.paidPaise + input.amountPaise;
    await tx.invoice.update({
      where: { id: invoice.id, gymId: invoice.gymId },
      data: { paidPaise, status: paidPaise === invoice.totalPaise ? 'PAID' : 'PARTLY_PAID' },
    });
    await this.audit.record(
      { action: 'payment', entity: 'Invoice', entityId: invoice.id, after: payment },
      tx,
    );
  }
}

/** Row lock on an invoice, then a fresh read: serialises payments and cancellation. */
async function lockInvoice(tx: Tx, id: string, gymId: string): Promise<Invoice> {
  await tx.$executeRaw`SELECT 1 FROM "Invoice" WHERE "id" = ${id} FOR NO KEY UPDATE`;
  const invoice = await tx.invoice.findFirst({ where: { id, gymId } });
  if (!invoice) throw new NotFoundException('Invoice not found');
  return invoice;
}
