import type { TenantClient } from '@fitflow/db';

/** Unpaid amount across a member's open invoices, in paise. */
export async function memberDuePaise(client: TenantClient, memberId: string): Promise<number> {
  const sums = await client.invoice.aggregate({
    where: { memberId, status: { in: ['UNPAID', 'PARTLY_PAID'] } },
    _sum: { totalPaise: true, paidPaise: true },
  });
  return (sums._sum.totalPaise ?? 0) - (sums._sum.paidPaise ?? 0);
}
