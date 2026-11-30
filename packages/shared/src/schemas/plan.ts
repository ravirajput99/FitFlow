import { z } from 'zod';
import { GST_RATES_BPS } from '../money';
import { optionalField as optional, paiseSchema, type FieldMode } from './common';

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
    isActive: z.boolean(),
  };
}

export const planCreateSchema = z.object({
  ...planFields('create'),
  joiningFeePaise: paiseSchema.default(0),
  taxRateBps: planFields('create').taxRateBps.default(1800),
  sacCode: planFields('create').sacCode.default(GYM_SAC_CODE),
  isActive: z.boolean().default(true),
});
export type PlanCreate = z.output<typeof planCreateSchema>;

/** Raw fields, not planCreateSchema.partial(): Zod 4 would re-apply the defaults on PATCH. */
export const planUpdateSchema = z.object(planFields('update')).partial();
export type PlanUpdateInput = z.input<typeof planUpdateSchema>;
export type PlanUpdate = z.output<typeof planUpdateSchema>;

export const planListQuerySchema = z.object({
  /** "true" also returns plans that are no longer sold. */
  includeInactive: z.enum(['true', 'false']).optional(),
});
export type PlanListQuery = z.output<typeof planListQuerySchema>;

export interface PlanDto {
  id: string;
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
