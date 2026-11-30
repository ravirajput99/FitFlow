import { z } from 'zod';
import { daysBetween } from '../dates';
import { isoDateSchema } from './common';

export interface ExpiringMembershipDto {
  membershipId: string;
  memberId: string;
  memberCode: string;
  memberName: string;
  phone: string;
  planName: string;
  endDate: string;
}

/** The owner's dashboard. Money in paise, dates in the gym's time zone. */
export interface ReportSummaryDto {
  today: string;
  /** Members with a running (or frozen) membership today. */
  activeMembers: number;
  checkInsToday: number;
  /** Ending in the next 7 days with no renewal sold yet. */
  expiringSoon: ExpiringMembershipDto[];
  dues: { count: number; totalPaise: number };
  collections: { todayPaise: number; monthPaise: number };
  followUpsDue: number;
  remindersToday: number;
}

export const paymentsExportQuerySchema = z
  .object({ from: isoDateSchema, to: isoDateSchema })
  .refine((q) => q.from <= q.to, { path: ['to'], message: '"To" must be on or after "from"' })
  .refine((q) => daysBetween(q.from, q.to) <= 366, {
    path: ['to'],
    message: 'Export at most one year at a time',
  });
export type PaymentsExportQuery = z.output<typeof paymentsExportQuerySchema>;
