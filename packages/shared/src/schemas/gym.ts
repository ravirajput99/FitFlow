import { z } from 'zod';
import { optionalField as optional, type FieldMode } from './common';

/** GST state codes (first two digits of a GSTIN). Decides CGST+SGST vs IGST on invoices. */
export const GST_STATES = [
  { code: '01', name: 'Jammu and Kashmir' },
  { code: '02', name: 'Himachal Pradesh' },
  { code: '03', name: 'Punjab' },
  { code: '04', name: 'Chandigarh' },
  { code: '05', name: 'Uttarakhand' },
  { code: '06', name: 'Haryana' },
  { code: '07', name: 'Delhi' },
  { code: '08', name: 'Rajasthan' },
  { code: '09', name: 'Uttar Pradesh' },
  { code: '10', name: 'Bihar' },
  { code: '11', name: 'Sikkim' },
  { code: '12', name: 'Arunachal Pradesh' },
  { code: '13', name: 'Nagaland' },
  { code: '14', name: 'Manipur' },
  { code: '15', name: 'Mizoram' },
  { code: '16', name: 'Tripura' },
  { code: '17', name: 'Meghalaya' },
  { code: '18', name: 'Assam' },
  { code: '19', name: 'West Bengal' },
  { code: '20', name: 'Jharkhand' },
  { code: '21', name: 'Odisha' },
  { code: '22', name: 'Chhattisgarh' },
  { code: '23', name: 'Madhya Pradesh' },
  { code: '24', name: 'Gujarat' },
  { code: '26', name: 'Dadra and Nagar Haveli and Daman and Diu' },
  { code: '27', name: 'Maharashtra' },
  { code: '29', name: 'Karnataka' },
  { code: '30', name: 'Goa' },
  { code: '31', name: 'Lakshadweep' },
  { code: '32', name: 'Kerala' },
  { code: '33', name: 'Tamil Nadu' },
  { code: '34', name: 'Puducherry' },
  { code: '35', name: 'Andaman and Nicobar Islands' },
  { code: '36', name: 'Telangana' },
  { code: '37', name: 'Andhra Pradesh' },
  { code: '38', name: 'Ladakh' },
] as const;

const GST_STATE_CODES = GST_STATES.map((s) => s.code) as [string, ...string[]];

const gstinSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, 'Enter a valid 15-character GSTIN');

const contactPhoneSchema = z
  .string()
  .trim()
  .regex(/^[+\d][\d\s-]{5,19}$/, 'Enter a valid phone number');

export const GSTIN_STATE_MISMATCH = 'GSTIN must start with the state code of the selected state';

/** A GSTIN's first two digits are its state code. True when either value is missing. */
export function gstinMatchesState(gstin?: string | null, stateCode?: string | null): boolean {
  return !gstin || !stateCode || gstin.startsWith(stateCode);
}

/**
 * PATCH /gym: every field optional; blank clears it (except name and invoice prefix).
 * The GSTIN/state check here only sees the fields sent; the API re-checks against the
 * stored values too.
 */
export const gymSettingsUpdateSchema = z
  .object({
    name: z.string().trim().min(1, 'Gym name is required').max(100),
    legalName: optional(z.string().trim().max(150), 'update'),
    gstin: optional(gstinSchema, 'update'),
    gstStateCode: optional(z.enum(GST_STATE_CODES, 'Choose a state'), 'update'),
    phone: optional(contactPhoneSchema, 'update'),
    email: optional(z.email('Enter a valid email').trim().toLowerCase(), 'update'),
    address: optional(z.string().trim().max(300), 'update'),
    city: optional(z.string().trim().max(60), 'update'),
    state: optional(z.string().trim().max(60), 'update'),
    pincode: optional(
      z
        .string()
        .trim()
        .regex(/^\d{6}$/, 'Enter a 6-digit PIN code'),
      'update',
    ),
    invoicePrefix: z
      .string()
      .trim()
      .toUpperCase()
      .regex(
        /^[A-Z0-9]{1,4}$/,
        'Up to 4 letters or numbers (GST caps invoice numbers at 16 characters)',
      ),
    openingHours: optional(z.string().trim().max(200), 'update'),
  })
  .partial()
  .refine((g) => gstinMatchesState(g.gstin, g.gstStateCode), {
    path: ['gstin'],
    message: GSTIN_STATE_MISMATCH,
  });
export type GymSettingsUpdateInput = z.input<typeof gymSettingsUpdateSchema>;
export type GymSettingsUpdate = z.output<typeof gymSettingsUpdateSchema>;

export interface GymDto {
  id: string;
  slug: string;
  name: string;
  legalName: string | null;
  gstin: string | null;
  gstStateCode: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  logoUrl: string | null;
  invoicePrefix: string;
  memberCodePrefix: string;
  openingHours: string | null;
  timezone: string;
}

function branchFields(mode: FieldMode) {
  return {
    name: z.string().trim().min(1, 'Branch name is required').max(60),
    address: optional(z.string().trim().max(300), mode),
    city: optional(z.string().trim().max(60), mode),
    phone: optional(contactPhoneSchema, mode),
  };
}

export const branchCreateSchema = z.object(branchFields('create'));
export type BranchCreate = z.output<typeof branchCreateSchema>;

export const branchUpdateSchema = z
  .object({ ...branchFields('update'), isActive: z.boolean() })
  .partial();
export type BranchUpdate = z.output<typeof branchUpdateSchema>;

export interface BranchDto {
  id: string;
  name: string;
  address: string | null;
  city: string | null;
  phone: string | null;
  isActive: boolean;
}
