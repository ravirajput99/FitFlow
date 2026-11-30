/** Integer paise -> rupees text for form inputs: 150050 -> "1500.50", 150000 -> "1500". */
export function paiseToRupees(paise: number): string {
  return (paise / 100).toFixed(2).replace(/\.00$/, '');
}

const inr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 2,
  minimumFractionDigits: 0,
});

/** Integer paise -> "₹1,500" / "₹1,500.5" for display. */
export function formatINR(paise: number): string {
  return inr.format(paise / 100);
}

/** GST slabs, in basis points. Gym services are 18%. */
export const GST_RATES_BPS = [0, 500, 1200, 1800, 2800] as const;

/** Tax on an amount, rounded to the nearest paisa. */
export function taxPaise(amountPaise: number, rateBps: number): number {
  return Math.round((amountPaise * rateBps) / 10_000);
}
