import type { InvoiceStatus } from '@fitflow/shared';
import { Badge } from '@fitflow/ui';

const LOOK: Record<
  InvoiceStatus,
  { label: string; tone: 'neutral' | 'success' | 'warning' | 'danger' }
> = {
  UNPAID: { label: 'Unpaid', tone: 'danger' },
  PARTLY_PAID: { label: 'Part paid', tone: 'warning' },
  PAID: { label: 'Paid', tone: 'success' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
};

export function InvoiceBadge({ status }: { status: InvoiceStatus }) {
  const { label, tone } = LOOK[status];
  return <Badge tone={tone}>{label}</Badge>;
}
