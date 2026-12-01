import { z } from 'zod';
import { emptyToUndefined, isoDateSchema, paginationQuerySchema } from './common';

export const checkInSchema = z.object({
  /** Member code or mobile (typed or scanned), or the QR code shown in the member app. */
  code: z
    .string({ error: 'Enter a member code or mobile number' })
    .trim()
    .min(1, 'Enter a member code or mobile number')
    .max(100),
});
export type CheckInInput = z.output<typeof checkInSchema>;

export const attendanceListQuerySchema = paginationQuerySchema.extend({
  /** Defaults to today (gym time zone). */
  date: z.preprocess(emptyToUndefined, isoDateSchema.optional()),
  memberId: z.preprocess(emptyToUndefined, z.string().max(40).optional()),
});
export type AttendanceListQuery = z.output<typeof attendanceListQuerySchema>;

export interface CheckInDto {
  id: string;
  memberId: string;
  memberCode: string;
  memberName: string;
  /** ISO timestamp of the check-in. */
  at: string;
}

/** What the front desk sees right after a check-in. */
export interface CheckInResultDto extends CheckInDto {
  /** true when the same member was already checked in a few minutes ago (double scan). */
  repeat: boolean;
  membership: { planName: string; endDate: string; daysLeft: number };
  /** Unpaid amount across the member's invoices; null if the caller cannot see billing. */
  duePaise: number | null;
}
