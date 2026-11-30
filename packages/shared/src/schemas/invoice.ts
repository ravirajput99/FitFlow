import { z } from 'zod';
import { emptyToUndefined, isoDateSchema, paginationQuerySchema, paiseSchema } from './common';

export const PAYMENT_MODES = ['CASH', 'UPI', 'CARD', 'BANK_TRANSFER', 'OTHER'] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

export const PAYMENT_MODE_LABELS: Record<PaymentMode, string> = {
  CASH: 'Cash',
  UPI: 'UPI',
  CARD: 'Card',
  BANK_TRANSFER: 'Bank transfer',
  OTHER: 'Other',
};

/** Stored invoice status, updated with every payment. */
export const INVOICE_STATUSES = ['UNPAID', 'PARTLY_PAID', 'PAID', 'CANCELLED'] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const paymentCreateSchema = z.object({
  amountPaise: paiseSchema.min(1, 'Enter an amount'),
  mode: z.enum(PAYMENT_MODES, 'Choose how it was paid'),
  /** UPI transaction ID, card slip number, cheque number… */
  reference: z.preprocess(emptyToUndefined, z.string().trim().max(60).optional()),
  /** Defaults to today. May be back-dated, never before the invoice date. */
  paidOn: z.preprocess(emptyToUndefined, isoDateSchema.optional()),
});
export type PaymentCreate = z.output<typeof paymentCreateSchema>;

export const invoiceCancelSchema = z.object({
  reason: z.string({ error: 'Give a reason' }).trim().min(1, 'Give a reason').max(300),
});
export type InvoiceCancel = z.output<typeof invoiceCancelSchema>;

export const invoiceListQuerySchema = paginationQuerySchema.extend({
  memberId: z.preprocess(emptyToUndefined, z.string().max(40).optional()),
  /** DUE = unpaid or partly paid. */
  status: z.preprocess(emptyToUndefined, z.enum([...INVOICE_STATUSES, 'DUE']).optional()),
});
export type InvoiceListQuery = z.output<typeof invoiceListQuerySchema>;

export interface PaymentDto {
  id: string;
  amountPaise: number;
  mode: PaymentMode;
  reference: string | null;
  paidOn: string;
  createdAt: string;
}

export interface InvoiceSummaryDto {
  id: string;
  number: string;
  issueDate: string;
  status: InvoiceStatus;
  memberId: string;
  buyerName: string;
  totalPaise: number;
  paidPaise: number;
  duePaise: number;
}

export interface InvoiceLineDto {
  description: string;
  sacCode: string;
  pricePaise: number;
  discountPaise: number;
  taxablePaise: number;
  taxRateBps: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalPaise: number;
}

/** Everything a printed GST invoice (or bill of supply) needs, as it was at issue time. */
export interface InvoiceDto extends InvoiceSummaryDto {
  financialYear: string;
  /** false = bill of supply: the gym had no GSTIN when it was issued, so no GST. */
  gstRegistered: boolean;
  seller: { name: string; gstin: string | null; address: string | null };
  buyerPhone: string;
  buyerAddress: string | null;
  memberCode: string;
  /** GST state code where the service is supplied (the gym's state). */
  placeOfSupply: string | null;
  membershipId: string | null;
  lines: InvoiceLineDto[];
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  payments: PaymentDto[];
  cancelledAt: string | null;
  cancelReason: string | null;
}
