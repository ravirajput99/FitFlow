import type { Prisma } from '@fitflow/db';
import { fromDateOnly, toDateOnly, type ExpiringMembershipDto } from '@fitflow/shared';

/**
 * Gym memberships (not PT packages) ending between `from` and `to` (inclusive) for which no later membership has
 * been sold: the people to call about renewing. Used by the dashboard and the reminders job.
 */
export async function expiringWithoutRenewal(
  tx: Prisma.TransactionClient,
  gymId: string,
  from: string,
  to: string,
): Promise<ExpiringMembershipDto[]> {
  const ending = await tx.membership.findMany({
    where: {
      gymId,
      status: 'ACTIVE',
      plan: { kind: 'MEMBERSHIP' },
      endDate: { gte: fromDateOnly(from), lte: fromDateOnly(to) },
      member: { deletedAt: null },
    },
    include: {
      plan: { select: { name: true } },
      member: { select: { memberCode: true, firstName: true, lastName: true, phone: true } },
    },
    orderBy: { endDate: 'asc' },
  });
  if (!ending.length) return [];

  const later = await tx.membership.findMany({
    where: {
      gymId,
      memberId: { in: ending.map((m) => m.memberId) },
      status: { not: 'CANCELLED' },
      plan: { kind: 'MEMBERSHIP' },
      startDate: { gt: fromDateOnly(from) },
    },
    select: { memberId: true, startDate: true },
  });
  return ending
    .filter((m) => !later.some((l) => l.memberId === m.memberId && l.startDate > m.endDate))
    .map((m) => ({
      membershipId: m.id,
      memberId: m.memberId,
      memberCode: m.member.memberCode,
      memberName: [m.member.firstName, m.member.lastName].filter(Boolean).join(' '),
      phone: m.member.phone,
      planName: m.plan.name,
      endDate: toDateOnly(m.endDate),
    }));
}
