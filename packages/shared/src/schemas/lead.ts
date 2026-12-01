import { z } from 'zod';
import {
  emptyToUndefined,
  indianMobileSchema,
  isoDateSchema,
  optionalField as optional,
  paginationQuerySchema,
  type FieldMode,
} from './common';

export const LEAD_STATUSES = ['NEW', 'CONTACTED', 'TRIAL', 'WON', 'LOST'] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];
export const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
  NEW: 'New',
  CONTACTED: 'Contacted',
  TRIAL: 'On trial',
  WON: 'Joined',
  LOST: 'Lost',
};

export const LEAD_SOURCES = ['WALK_IN', 'PHONE', 'WEBSITE', 'SOCIAL', 'REFERRAL', 'OTHER'] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];
export const LEAD_SOURCE_LABELS: Record<LeadSource, string> = {
  WALK_IN: 'Walk-in',
  PHONE: 'Phone call',
  WEBSITE: 'Website',
  SOCIAL: 'Instagram / Facebook',
  REFERRAL: 'Referral',
  OTHER: 'Other',
};

function leadFields(mode: FieldMode) {
  return {
    name: z.string().trim().min(1, 'Name is required').max(100),
    phone: indianMobileSchema,
    email: optional(z.email('Enter a valid email').trim().toLowerCase(), mode),
    source: z.enum(LEAD_SOURCES),
    /** What they are interested in: plan, goal, timing… */
    interest: optional(z.string().trim().max(200), mode),
    notes: optional(z.string().trim().max(1000), mode),
    /** Next follow-up call; blank = none planned. */
    followUpOn: optional(isoDateSchema, mode),
  };
}

export const leadCreateSchema = z.object({
  ...leadFields('create'),
  source: z.enum(LEAD_SOURCES).default('WALK_IN'),
});
export type LeadCreate = z.output<typeof leadCreateSchema>;

/** WON is set only by converting the enquiry into a member, never by editing. */
export const EDITABLE_LEAD_STATUSES = ['NEW', 'CONTACTED', 'TRIAL', 'LOST'] as const;

/** Raw fields, not leadCreateSchema.partial(): Zod 4 would re-apply the defaults on PATCH. */
export const leadUpdateSchema = z
  .object({ ...leadFields('update'), status: z.enum(EDITABLE_LEAD_STATUSES) })
  .partial();
export type LeadUpdate = z.output<typeof leadUpdateSchema>;

/** due = open leads whose follow-up date is today or earlier. */
export const LEAD_VIEWS = ['due', 'open', 'won', 'lost', 'all'] as const;
export const leadListQuerySchema = paginationQuerySchema.extend({
  view: z.enum(LEAD_VIEWS).default('open'),
  search: z.preprocess(emptyToUndefined, z.string().trim().max(100).optional()),
});
export type LeadListQuery = z.output<typeof leadListQuerySchema>;

export interface LeadDto {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  source: LeadSource;
  status: LeadStatus;
  interest: string | null;
  notes: string | null;
  followUpOn: string | null;
  /** Set once converted into a member. */
  memberId: string | null;
  createdAt: string;
  updatedAt: string;
}
