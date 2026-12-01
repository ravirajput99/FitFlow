import { taxPaise } from './money';

/**
 * GST maths shared by the API (invoices) and the web (price previews), so both always agree.
 *
 * - 'intra': CGST + SGST, each half the rate (supplier state = place of supply).
 * - 'inter': IGST at the full rate.
 * - 'none':  the gym has no GSTIN, so it issues a bill of supply without tax.
 */
export type GstMode = 'intra' | 'inter' | 'none';

export interface ChargeLine {
  description: string;
  sacCode: string;
  pricePaise: number;
  discountPaise: number;
  taxRateBps: number;
}

export interface TaxedLine extends ChargeLine {
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalPaise: number;
}

export interface TaxedTotals {
  lines: TaxedLine[];
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalPaise: number;
}

/** Tax per line (rounded per line, as printed on the invoice), then summed. */
export function taxLines(lines: ChargeLine[], mode: GstMode): TaxedTotals {
  const taxed = lines.map((l): TaxedLine => {
    const taxablePaise = l.pricePaise - l.discountPaise;
    const rate = mode === 'none' ? 0 : l.taxRateBps;
    const half = mode === 'intra' ? taxPaise(taxablePaise, rate / 2) : 0;
    const igstPaise = mode === 'inter' ? taxPaise(taxablePaise, rate) : 0;
    return {
      ...l,
      taxRateBps: rate,
      taxablePaise,
      cgstPaise: half,
      sgstPaise: half,
      igstPaise,
      totalPaise: taxablePaise + 2 * half + igstPaise,
    };
  });
  const sum = (
    key: keyof Pick<
      TaxedLine,
      'taxablePaise' | 'cgstPaise' | 'sgstPaise' | 'igstPaise' | 'totalPaise'
    >,
  ) => taxed.reduce((acc, l) => acc + l[key], 0);
  return {
    lines: taxed,
    taxablePaise: sum('taxablePaise'),
    cgstPaise: sum('cgstPaise'),
    sgstPaise: sum('sgstPaise'),
    igstPaise: sum('igstPaise'),
    totalPaise: sum('totalPaise'),
  };
}

/** Invoice lines for a plan sale: the plan (less discount) and, if due, the joining fee. */
export function membershipChargeLines(
  plan: {
    name: string;
    /** PT packages are described by their sessions. */
    kind?: 'MEMBERSHIP' | 'PT';
    sessions?: number | null;
    durationDays: number;
    pricePaise: number;
    joiningFeePaise: number;
    taxRateBps: number;
    sacCode: string;
  },
  discountPaise: number,
  withJoiningFee: boolean,
): ChargeLine[] {
  const lines: ChargeLine[] = [
    {
      description:
        plan.kind === 'PT'
          ? `${plan.name}: ${plan.sessions} personal-training sessions (${plan.durationDays} days)`
          : `${plan.name} membership (${plan.durationDays} days)`,
      sacCode: plan.sacCode,
      pricePaise: plan.pricePaise,
      discountPaise,
      taxRateBps: plan.taxRateBps,
    },
  ];
  if (withJoiningFee && plan.joiningFeePaise > 0) {
    lines.push({
      description: 'Joining fee',
      sacCode: plan.sacCode,
      pricePaise: plan.joiningFeePaise,
      discountPaise: 0,
      taxRateBps: plan.taxRateBps,
    });
  }
  return lines;
}

/** Indian financial year (April–March) of a date: "2026-11-30" -> "2026-27". */
export function financialYear(date: string): string {
  const year = Number(date.slice(0, 4));
  const start = Number(date.slice(5, 7)) >= 4 ? year : year - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

/**
 * GST invoice number, e.g. "INV/26-27/0001". The law caps it at 16 characters, which is
 * why invoice prefixes are limited to 4 characters (4 + 1 + 5 + 1 + up to 5 digits).
 */
export function invoiceNumber(prefix: string, fy: string, sequence: number): string {
  return `${prefix}/${fy.slice(2)}/${String(sequence).padStart(4, '0')}`;
}
