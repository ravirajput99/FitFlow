import { z } from 'zod';
import { GST_RATES_BPS } from '../money';
import { optionalField as optional, paiseSchema, type FieldMode } from './common';

/** MEMBERSHIP = gym access for a period. PT = personal-training package (a number of sessions). */
export const PLAN_KINDS = ['MEMBERSHIP', 'PT'] as const;
export type PlanKind = (typeof PLAN_KINDS)[number];

/** Services Accounting Code for gyms / fitness centres. */
export const GYM_SAC_CODE = '999723';

function planFields(mode: FieldMode) {
  return {
    name: z.string().trim().min(1, 'Plan name is required').max(60),
    description: optional(z.string().trim().max(300), mode),
    durationDays: z.coerce
      .number('Enter the number of days')
      .int('Whole days only')
      .min(1, 'At least 1 day')
      .max(1830, 'At most 5 years'),
    pricePaise: paiseSchema,
    joiningFeePaise: paiseSchema,
    taxRateBps: z.coerce
      .number()
      .int()
      .refine((v) => (GST_RATES_BPS as readonly number[]).includes(v), 'Choose a GST rate'),
    sacCode: z
      .string()
      .trim()
      .regex(/^\d{4,8}$/, 'SAC code is 4 to 8 digits'),
    /** PT plans only: sessions in the package. */
    sessions: optional(z.coerce.number().int('Whole sessions').min(1).max(500), mode),
    isActive: z.boolean(),
  };
}

const ptNeedsSessions = {
  message: 'How many sessions are in the package?',
  path: ['sessions'],
};

export const planCreateSchema = z
  .object({
    ...planFields('create'),
    /** Fixed once created: memberships already sold depend on it. */
    kind: z.enum(PLAN_KINDS).default('MEMBERSHIP'),
    joiningFeePaise: paiseSchema.default(0),
    taxRateBps: planFields('create').taxRateBps.default(1800),
    sacCode: planFields('create').sacCode.default(GYM_SAC_CODE),
    isActive: z.boolean().default(true),
  })
  .refine((p) => p.kind !== 'PT' || !!p.sessions, ptNeedsSessions)
  .transform((p) => (p.kind === 'PT' ? p : { ...p, sessions: undefined }));
export type PlanCreate = z.output<typeof planCreateSchema>;

/** Raw fields, not planCreateSchema.partial(): Zod 4 would re-apply the defaults on PATCH. */
export const planUpdateSchema = z.object(planFields('update')).partial();
export type PlanUpdate = z.output<typeof planUpdateSchema>;

export const planListQuerySchema = z.object({
  /** "true" also returns plans that are no longer sold. */
  includeInactive: z.enum(['true', 'false']).optional(),
});
export type PlanListQuery = z.output<typeof planListQuerySchema>;

export interface PlanDto {
  id: string;
  kind: PlanKind;
  /** PT plans: sessions in the package; null for memberships. */
  sessions: number | null;
  name: string;
  description: string | null;
  durationDays: number;
  pricePaise: number;
  joiningFeePaise: number;
  taxRateBps: number;
  sacCode: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}
