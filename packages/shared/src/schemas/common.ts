import { z } from 'zod';
import { normalizeIndianMobile } from '../phone';

const isBlank = (v: unknown) => v === null || (typeof v === 'string' && v.trim() === '');

/** HTML forms send "" for empty optional fields; treat that (and null) as "not provided". */
export const emptyToUndefined = (v: unknown) => (isBlank(v) ? undefined : v);

/** For PATCH: a blank field means "clear this value". */
export const emptyToNull = (v: unknown) => (isBlank(v) ? null : v);

export const indianMobileSchema = z
  .string()
  .trim()
  .transform((v, ctx) => {
    const normalized = normalizeIndianMobile(v);
    if (!normalized) {
      ctx.addIssue({ code: 'custom', message: 'Enter a valid 10-digit Indian mobile number' });
      return z.NEVER;
    }
    return normalized;
  });

export const gymSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/, 'Use 3-40 lowercase letters, numbers or dashes');

export const isoDateSchema = z.iso.date();

export type FieldMode = 'create' | 'update';

/**
 * Optional field semantics shared by every create/PATCH schema:
 *  - create: blank/null -> not set.
 *  - update (PATCH): missing -> leave unchanged; blank/null -> clear the stored value.
 */
export function optionalField<T extends z.ZodType>(schema: T, mode: FieldMode) {
  return mode === 'create'
    ? z.preprocess(emptyToUndefined, schema.optional())
    : z.preprocess(emptyToNull, schema.nullable().optional());
}

/** Largest amount accepted anywhere: ₹10,00,000 (fits comfortably in a 32-bit int). */
export const MAX_PAISE = 10_00_000_00;

/** Money in the API is always integer paise. */
export const paiseSchema = z.number().int().min(0).max(MAX_PAISE, 'Amount is too large');

/**
 * Money as typed by staff ("1500", "1,500.50", "₹1500") -> integer paise.
 * Forms use this in place of `paiseSchema` so the API still receives paise.
 */
export const rupeesSchema = z.union([z.string(), z.number()]).transform((value, ctx) => {
  const s = String(value).replace(/[,\s₹]/g, '');
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(s)) {
    ctx.addIssue({ code: 'custom', message: 'Enter an amount like 1500 or 1500.50' });
    return z.NEVER;
  }
  const [rupees = '0', fraction = ''] = s.split('.');
  const paise = Number(rupees) * 100 + Number(fraction.padEnd(2, '0'));
  if (paise > MAX_PAISE) {
    ctx.addIssue({ code: 'custom', message: 'Amount is too large' });
    return z.NEVER;
  }
  return paise;
});

export const paginationQuerySchema = z.object({
  // Capped: a huge page means a huge OFFSET, which makes Postgres scan the whole table.
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export interface Paginated<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}
