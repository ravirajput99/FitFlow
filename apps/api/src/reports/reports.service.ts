import { Injectable } from '@nestjs/common';
import {
  PAYMENT_MODE_LABELS,
  addDays,
  fromDateOnly,
  paiseToRupees,
  toCsv,
  toDateOnly,
  type PaymentsExportQuery,
  type ReportSummaryDto,
} from '@fitflow/shared';
import { expiringWithoutRenewal } from '../memberships/expiring';
import { TenantDbService } from '../prisma/tenant-db.service';

/** Owner dashboard numbers and spreadsheet exports for the caller's gym. */
@Injectable()
export class ReportsService {
  constructor(private readonly db: TenantDbService) {}

  async summary(): Promise<ReportSummaryDto> {
    const gymId = this.db.gymId;
    const today = await this.db.today();
    const day = fromDateOnly(today);
    const monthStart = fromDateOnly(`${today.slice(0, 8)}01`);

    return this.db.transaction(async (tx) => {
      const [
        active,
        checkInsToday,
        expiringSoon,
        dues,
        todayPaid,
        monthPaid,
        followUpsDue,
        remindersToday,
      ] = await Promise.all([
        tx.membership.findMany({
          where: {
            gymId,
            OR: [
              { status: 'ACTIVE', startDate: { lte: day }, endDate: { gte: day } },
              { status: 'FROZEN' },
            ],
            plan: { kind: 'MEMBERSHIP' },
            member: { deletedAt: null },
          },
          distinct: ['memberId'],
          select: { memberId: true },
        }),
        tx.checkIn.count({ where: { gymId, date: day } }),
        expiringWithoutRenewal(tx, gymId, today, addDays(today, 7)),
        tx.invoice.aggregate({
          where: { gymId, status: { in: ['UNPAID', 'PARTLY_PAID'] } },
          _count: true,
          _sum: { totalPaise: true, paidPaise: true },
        }),
        tx.payment.aggregate({ where: { gymId, paidOn: day }, _sum: { amountPaise: true } }),
        tx.payment.aggregate({
          where: { gymId, paidOn: { gte: monthStart, lte: day } },
          _sum: { amountPaise: true },
        }),
        tx.lead.count({
          where: { gymId, status: { in: ['NEW', 'CONTACTED', 'TRIAL'] }, followUpOn: { lte: day } },
        }),
        tx.reminder.count({ where: { gymId, date: day, status: 'SENT' } }),
      ]);
      return {
        today,
        activeMembers: active.length,
        checkInsToday,
        expiringSoon,
        dues: {
          count: dues._count,
          totalPaise: (dues._sum.totalPaise ?? 0) - (dues._sum.paidPaise ?? 0),
        },
        collections: {
          todayPaise: todayPaid._sum.amountPaise ?? 0,
          monthPaise: monthPaid._sum.amountPaise ?? 0,
        },
        followUpsDue,
        remindersToday,
      };
    });
  }

  /** Payments received in a date range, as CSV that Excel opens (with BOM for ₹ and Hindi). */
  async paymentsCsv(query: PaymentsExportQuery): Promise<string> {
    const payments = await this.db.client.payment.findMany({
      where: { paidOn: { gte: fromDateOnly(query.from), lte: fromDateOnly(query.to) } },
      include: { invoice: { select: { number: true, buyerName: true } } },
      orderBy: [{ paidOn: 'asc' }, { createdAt: 'asc' }],
    });
    return (
      '\uFEFF' +
      toCsv([
        ['Date', 'Invoice', 'Member', 'Mode', 'Reference', 'Amount (INR)'],
        ...payments.map((p) => [
          toDateOnly(p.paidOn),
          p.invoice.number,
          p.invoice.buyerName,
          PAYMENT_MODE_LABELS[p.mode],
          p.reference ?? '',
          paiseToRupees(p.amountPaise),
        ]),
      ])
    );
  }
}
