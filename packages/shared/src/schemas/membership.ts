import { z } from 'zod';
import { emptyToUndefined, isoDateSchema, paginationQuerySchema, paiseSchema } from './common';
import { paymentCreateSchema, type InvoiceStatus } from './invoice';
import type { PlanKind } from './plan';

/** Stored status. "Upcoming" and "expired" are also derived from the dates (see below). */
export const MEMBERSHIP_STATUSES = ['ACTIVE', 'FROZEN', 'EXPIRED', 'CANCELLED'] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

/** What staff see: ACTIVE splits into UPCOMING / ACTIVE / EXPIRED by today's date. */
export type MembershipDisplayStatus = 'UPCOMING' | 'ACTIVE' | 'FROZEN' | 'EXPIRED' | 'CANCELLED';

export function membershipDisplayStatus(
  m: { status: MembershipStatus; startDate: string; endDate: string },
  today: string,
): MembershipDisplayStatus {
  if (m.status !== 'ACTIVE') return m.status;
  if (today < m.startDate) return 'UPCOMING';
  if (today > m.endDate) return 'EXPIRED';
  return 'ACTIVE';
}

const optionalText = (max: number) =>
  z.preprocess(emptyToUndefined, z.string().trim().max(max).optional());

export const membershipCreateSchema = z.object({
  memberId: z.string().min(1, 'Choose a member').max(40),
  planId: z.string().min(1, 'Choose a plan').max(40),
  /** Omit to start automatically: the day after the current membership ends, else today. */
  startDate: z.preprocess(emptyToUndefined, isoDateSchema.optional()),
  discountPaise: paiseSchema.default(0),
  /** Required for PT packages: who trains the member. */
  trainerId: z.preprocess(emptyToUndefined, z.string().max(40).optional()),
  notes: optionalText(300),
  /** Money collected at the counter with the sale; omit to bill only. */
  payment: paymentCreateSchema.omit({ paidOn: true }).optional(),
});
export type MembershipCreate = z.output<typeof membershipCreateSchema>;

export const membershipFreezeSchema = z.object({
  /** Defaults to today. May be back-dated (e.g. member was away since last week). */
  fromDate: z.preprocess(emptyToUndefined, isoDateSchema.optional()),
});
export type MembershipFreeze = z.output<typeof membershipFreezeSchema>;

export const membershipCancelSchema = z.object({
  reason: z.string({ error: 'Give a reason' }).trim().min(1, 'Give a reason').max(300),
});
export type MembershipCancel = z.output<typeof membershipCancelSchema>;

export const membershipListQuerySchema = paginationQuerySchema.extend({
  memberId: z.preprocess(emptyToUndefined, z.string().max(40).optional()),
  /** A trainer's PT clients (the trainer app). */
  trainerId: z.preprocess(emptyToUndefined, z.string().max(40).optional()),
  /** "running": not cancelled and not yet ended (gym date). */
  status: z.preprocess(emptyToUndefined, z.enum(['running']).optional()),
});
export type MembershipListQuery = z.output<typeof membershipListQuerySchema>;

export interface MembershipDto {
  id: string;
  memberId: string;
  memberName: string;
  planId: string;
  planName: string;
  planKind: PlanKind;
  /** PT packages: trainer, sessions bought and used. */
  trainerId: string | null;
  trainerName: string | null;
  sessions: number | null;
  sessionsUsed: number;
  startDate: string;
  endDate: string;
  status: MembershipStatus;
  displayStatus: MembershipDisplayStatus;
  /** Days left including today; null unless the membership is running. */
  daysLeft: number | null;
  pricePaise: number;
  discountPaise: number;
  joiningFeePaise: number;
  frozenFrom: string | null;
  frozenDays: number;
  cancelledAt: string | null;
  cancelReason: string | null;
  notes: string | null;
  createdAt: string;
  /** The invoice issued with the sale (none for memberships sold before billing existed). */
  invoice: {
    id: string;
    number: string;
    status: InvoiceStatus;
    totalPaise: number;
    paidPaise: number;
  } | null;
}

/** Compact form shown in the members list. */
export interface MembershipSummary {
  id: string;
  planName: string;
  startDate: string;
  endDate: string;
  displayStatus: MembershipDisplayStatus;
}

export const ptSessionCreateSchema = z.object({
  /** Defaults to today (gym time zone). */
  date: z.preprocess(emptyToUndefined, isoDateSchema.optional()),
  notes: optionalText(200),
});
export type PtSessionCreate = z.output<typeof ptSessionCreateSchema>;

export interface PtSessionDto {
  id: string;
  membershipId: string;
  date: string;
  notes: string | null;
  loggedByName: string | null;
  createdAt: string;
}
