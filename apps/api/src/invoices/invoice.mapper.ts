import type { Invoice, InvoiceItem, Payment, Prisma } from '@fitflow/db';
import { toDateOnly, type InvoiceDto, type InvoiceSummaryDto } from '@fitflow/shared';

export type InvoiceWithDetails = Invoice & {
  items: InvoiceItem[];
  payments: Payment[];
  member: { memberCode: string };
};

/** Prisma `include` for a full invoice. */
export const INVOICE_DETAILS = {
  items: { orderBy: { id: 'asc' } },
  payments: { orderBy: [{ paidOn: 'asc' }, { createdAt: 'asc' }] },
  member: { select: { memberCode: true } },
} satisfies Prisma.InvoiceInclude;

export function toInvoiceSummary(i: Invoice): InvoiceSummaryDto {
  return {
    id: i.id,
    number: i.number,
    issueDate: toDateOnly(i.issueDate),
    status: i.status,
    memberId: i.memberId,
    buyerName: i.buyerName,
    totalPaise: i.totalPaise,
    paidPaise: i.paidPaise,
    duePaise: i.status === 'CANCELLED' ? 0 : i.totalPaise - i.paidPaise,
  };
}

export function toInvoiceDto(i: InvoiceWithDetails): InvoiceDto {
  return {
    ...toInvoiceSummary(i),
    financialYear: i.financialYear,
    gstRegistered: i.gstRegistered,
    seller: {
      name: i.sellerName,
      gstin: i.sellerGstin,
      address: i.sellerAddress,
    },
    buyerPhone: i.buyerPhone,
    buyerAddress: i.buyerAddress,
    memberCode: i.member.memberCode,
    placeOfSupply: i.placeOfSupply,
    membershipId: i.membershipId,
    lines: i.items.map((l) => ({
      description: l.description,
      sacCode: l.sacCode,
      pricePaise: l.pricePaise,
      discountPaise: l.discountPaise,
      taxablePaise: l.taxablePaise,
      taxRateBps: l.taxRateBps,
      cgstPaise: l.cgstPaise,
      sgstPaise: l.sgstPaise,
      igstPaise: l.igstPaise,
      totalPaise: l.totalPaise,
    })),
    taxablePaise: i.taxablePaise,
    cgstPaise: i.cgstPaise,
    sgstPaise: i.sgstPaise,
    igstPaise: i.igstPaise,
    payments: i.payments.map((p) => ({
      id: p.id,
      amountPaise: p.amountPaise,
      mode: p.mode,
      reference: p.reference,
      paidOn: toDateOnly(p.paidOn),
      createdAt: p.createdAt.toISOString(),
    })),
    cancelledAt: i.cancelledAt?.toISOString() ?? null,
    cancelReason: i.cancelReason,
  };
}
