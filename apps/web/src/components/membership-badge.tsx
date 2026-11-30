import type { MembershipDisplayStatus } from '@fitflow/shared';
import { Badge } from '@fitflow/ui';

const LOOK: Record<
  MembershipDisplayStatus,
  { label: string; tone: 'neutral' | 'success' | 'warning' | 'danger' }
> = {
  ACTIVE: { label: 'Active', tone: 'success' },
  UPCOMING: { label: 'Upcoming', tone: 'neutral' },
  FROZEN: { label: 'Frozen', tone: 'warning' },
  EXPIRED: { label: 'Expired', tone: 'danger' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
};

export function MembershipBadge({ status }: { status: MembershipDisplayStatus }) {
  const { label, tone } = LOOK[status];
  return <Badge tone={tone}>{label}</Badge>;
}
