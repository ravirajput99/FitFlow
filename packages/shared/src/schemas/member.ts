import { z } from 'zod';
import {
  emptyToUndefined,
  indianMobileSchema,
  isoDateSchema,
  optionalField as optional,
  paginationQuerySchema,
  type FieldMode,
} from './common';
import type { MembershipSummary } from './membership';

export const GENDERS = ['MALE', 'FEMALE', 'OTHER'] as const;
export const genderSchema = z.enum(GENDERS);
export type Gender = z.infer<typeof genderSchema>;

function memberFields(mode: FieldMode) {
  return {
    firstName: z.string().trim().min(1, 'First name is required').max(60),
    lastName: optional(z.string().trim().max(60), mode),
    phone: indianMobileSchema,
    email: optional(z.email('Enter a valid email').trim().toLowerCase(), mode),
    gender: optional(genderSchema, mode),
    dateOfBirth: optional(isoDateSchema, mode),
    address: optional(z.string().trim().max(300), mode),
    emergencyContactName: optional(z.string().trim().max(80), mode),
    emergencyContactPhone: optional(indianMobileSchema, mode),
    medicalNotes: optional(z.string().trim().max(1000), mode),
    tags: z.array(z.string().trim().min(1).max(30)).max(20),
    branchId: optional(z.string().max(40), mode),
    /** The member's personal trainer (a staff login with the Trainer role). */
    trainerId: optional(z.string().max(40), mode),
  };
}

export const memberCreateSchema = z.object({
  ...memberFields('create'),
  tags: memberFields('create').tags.default([]),
});
export type MemberCreate = z.output<typeof memberCreateSchema>;

/**
 * Built from the raw fields, not memberCreateSchema.partial(): in Zod 4 `.partial()` still
 * applies defaults, so a PATCH without `tags` would silently clear the member's tags.
 */
export const memberUpdateSchema = z.object(memberFields('update')).partial();
export type MemberUpdate = z.output<typeof memberUpdateSchema>;

/**
 * The membership a member already has in the gym's previous software. It keeps its dates and
 * gets no invoice: it was billed there.
 */
export const importedMembershipSchema = z
  .object({
    planId: z.string().min(1, 'Pick a plan').max(40),
    startDate: isoDateSchema,
    endDate: isoDateSchema,
  })
  .refine((m) => m.endDate >= m.startDate, {
    path: ['endDate'],
    message: 'Ends before it starts',
  });

export const memberImportRowSchema = memberCreateSchema
  .omit({ branchId: true, trainerId: true })
  .extend({ membership: importedMembershipSchema.optional() });

/**
 * Bulk import (a spreadsheet, often from another gym software). Each request is all or
 * nothing; the web app sends a big file in parts of 500.
 */
export const memberImportSchema = z.object({
  rows: z
    .array(memberImportRowSchema)
    .min(1, 'The file has no members')
    .max(500, 'Send at most 500 members at a time'),
});
export type MemberImport = z.output<typeof memberImportSchema>;

export interface MemberImportResult {
  created: number;
  codes: string[];
  /** Rows of this request whose mobile already belongs to a member: left as they are. */
  skipped: { row: number; memberCode: string }[];
}

export const memberListQuerySchema = paginationQuerySchema.extend({
  search: z.preprocess(emptyToUndefined, z.string().trim().max(100).optional()),
  /** Only this trainer's clients (the trainer app's client list). */
  trainerId: z.preprocess(emptyToUndefined, z.string().max(40).optional()),
});
export type MemberListQuery = z.output<typeof memberListQuerySchema>;

/** Member as returned by the API (dates serialised as ISO strings). */
export interface MemberDto {
  id: string;
  memberCode: string;
  firstName: string;
  lastName: string | null;
  fullName: string;
  phone: string;
  email: string | null;
  gender: Gender | null;
  dateOfBirth: string | null;
  address: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  medicalNotes: string | null;
  tags: string[];
  branchId: string | null;
  trainerId: string | null;
  photoUrl: string | null;
  joinedAt: string;
  createdAt: string;
  updatedAt: string;
  /** Set when the member was removed: such members are read-only and missing from lists. */
  deletedAt: string | null;
  /** Only in list results: the membership that matters today (running, else next, else last). */
  currentMembership?: MembershipSummary | null;
}
