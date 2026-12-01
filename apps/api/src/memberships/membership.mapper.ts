import type { Membership, Prisma } from '@fitflow/db';
import {
  daysBetween,
  membershipDisplayStatus,
  toDateOnly,
  type MembershipDto,
  type MembershipSummary,
} from '@fitflow/shared';

/** Prisma `include` for summaries (members list). */
export const WITH_PLAN_NAME = { plan: { select: { name: true, kind: true } } } as const;

/** Prisma `include` for full membership reads (toMembershipDto needs all of it). */
export const MEMBERSHIP_INCLUDE = {
  ...WITH_PLAN_NAME,
  invoice: { select: { id: true, number: true, status: true, totalPaise: true, paidPaise: true } },
  member: { select: { firstName: true, lastName: true } },
  trainer: { select: { name: true } },
  _count: { select: { ptSessions: true } },
} as const;

export type MembershipWithPlan = Prisma.MembershipGetPayload<{
  include: typeof MEMBERSHIP_INCLUDE;
}>;
type MembershipSummaryRow = Membership & { plan: { name: string } };

function dates(m: Membership, today: string) {
  const startDate = toDateOnly(m.startDate);
  const endDate = toDateOnly(m.endDate);
  return {
    startDate,
    endDate,
    displayStatus: membershipDisplayStatus({ status: m.status, startDate, endDate }, today),
  };
}

export function toMembershipDto(m: MembershipWithPlan, today: string): MembershipDto {
  const d = dates(m, today);
  return {
    id: m.id,
    memberId: m.memberId,
    memberName: [m.member.firstName, m.member.lastName].filter(Boolean).join(' '),
    planId: m.planId,
    planName: m.plan.name,
    planKind: m.plan.kind,
    trainerId: m.trainerId,
    trainerName: m.trainer?.name ?? null,
    sessions: m.sessions,
    sessionsUsed: m._count.ptSessions,
    ...d,
    status: m.status,
    daysLeft: d.displayStatus === 'ACTIVE' ? daysBetween(today, d.endDate) + 1 : null,
    pricePaise: m.pricePaise,
    discountPaise: m.discountPaise,
    joiningFeePaise: m.joiningFeePaise,
    frozenFrom: m.frozenFrom ? toDateOnly(m.frozenFrom) : null,
    frozenDays: m.frozenDays,
    cancelledAt: m.cancelledAt?.toISOString() ?? null,
    cancelReason: m.cancelReason,
    notes: m.notes,
    createdAt: m.createdAt.toISOString(),
    invoice: m.invoice ?? null,
  };
}

/**
 * The membership that matters today for the members list: the running or frozen one,
 * else the next upcoming one, else the most recent. Expects non-cancelled rows.
 */
export function pickCurrentMembership(
  memberships: MembershipSummaryRow[],
  today: string,
): MembershipSummary | null {
  const summaries = memberships.map((m) => ({
    id: m.id,
    planName: m.plan.name,
    ...dates(m, today),
  }));
  const rank = { ACTIVE: 0, FROZEN: 0, UPCOMING: 1, EXPIRED: 2, CANCELLED: 3 } as const;
  return (
    summaries.sort(
      (a, b) =>
        rank[a.displayStatus] - rank[b.displayStatus] ||
        // Among upcoming ones the soonest first; among past ones the latest first.
        (a.displayStatus === 'UPCOMING'
          ? a.startDate.localeCompare(b.startDate)
          : b.endDate.localeCompare(a.endDate)),
    )[0] ?? null
  );
}
