import { z } from 'zod';
import {
  emptyToUndefined,
  isoDateSchema,
  optionalField as optional,
  type FieldMode,
} from './common';

/** Members can book from today up to this many days ahead. */
export const BOOKING_WINDOW_DAYS = 7;

export const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

function classFields(mode: FieldMode) {
  return {
    name: z.string().trim().min(1, 'Name is required').max(60),
    description: optional(z.string().trim().max(300), mode),
    trainerId: optional(z.string().max(40), mode),
    capacity: z.coerce.number().int('Whole number').min(1, 'At least 1').max(200),
    /** 0 = Sunday … 6 = Saturday. */
    daysOfWeek: z
      .array(z.coerce.number().int().min(0).max(6))
      .min(1, 'Pick at least one day')
      .max(7)
      .transform((days) => [...new Set(days)].sort()),
    /** Gym time, 24 h. */
    startTime: z
      .string()
      .trim()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM, e.g. 07:30 or 18:00'),
    durationMin: z.coerce.number().int().min(10, 'At least 10 minutes').max(240),
    isActive: z.boolean(),
  };
}

export const classCreateSchema = z.object({
  ...classFields('create'),
  isActive: z.boolean().default(true),
});
export type ClassCreate = z.output<typeof classCreateSchema>;

export const classUpdateSchema = z.object(classFields('update')).partial();
export type ClassUpdate = z.output<typeof classUpdateSchema>;

export interface ClassDto {
  id: string;
  name: string;
  description: string | null;
  trainerId: string | null;
  trainerName: string | null;
  capacity: number;
  daysOfWeek: number[];
  startTime: string;
  durationMin: number;
  isActive: boolean;
}

export const scheduleQuerySchema = z.object({
  /** Defaults to today (gym time zone). */
  date: z.preprocess(emptyToUndefined, isoDateSchema.optional()),
});
export type ScheduleQuery = z.output<typeof scheduleQuerySchema>;

export const BOOKING_STATUSES = ['BOOKED', 'WAITLIST', 'CANCELLED'] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

/** One day's session of a class. */
export interface ClassSessionDto {
  classId: string;
  name: string;
  trainerName: string | null;
  date: string;
  startTime: string;
  durationMin: number;
  capacity: number;
  booked: number;
  waitlisted: number;
  /** Member app only: the caller's booking for this session, if any. */
  myBooking?: { id: string; status: BookingStatus } | null;
}

export const bookingCreateSchema = z.object({
  date: isoDateSchema,
  /** Staff booking for a member; the member app books for the caller. */
  memberId: z.preprocess(emptyToUndefined, z.string().max(40).optional()),
});
export type BookingCreate = z.output<typeof bookingCreateSchema>;

export interface ClassBookingDto {
  id: string;
  classId: string;
  memberId: string;
  memberName: string;
  memberCode: string;
  date: string;
  status: BookingStatus;
  createdAt: string;
}
