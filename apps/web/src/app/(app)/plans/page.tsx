'use client';

import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { PERMISSIONS, formatINR, type PlanDto } from '@fitflow/shared';
import { Badge, Card, buttonVariants } from '@fitflow/ui';
import { api } from '@/lib/api-client';
import { useCan } from '@/lib/use-me';

export default function PlansPage() {
  const can = useCan();
  const canEdit = can(PERMISSIONS.PLANS_WRITE);
  const [showInactive, setShowInactive] = useState(false);

  const { data, isPending, isError, error } = useQuery({
    queryKey: ['plans', { includeInactive: showInactive }],
    queryFn: () => api<PlanDto[]>(`/plans?includeInactive=${showInactive}`),
  });

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Plans</h1>
          <p className="text-sm text-fg-muted">Memberships you sell. Prices exclude GST.</p>
        </div>
        {canEdit && (
          <Link href="/plans/new" className={buttonVariants()}>
            <Plus size={16} aria-hidden /> Add plan
          </Link>
        )}
      </div>

      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="h-4 w-4"
          checked={showInactive}
          onChange={(e) => setShowInactive(e.target.checked)}
        />
        Show plans no longer on sale
      </label>

      <Card className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="border-b border-border text-xs uppercase tracking-wide text-fg-muted">
            <tr>
              <th className="px-4 py-3 font-medium">Plan</th>
              <th className="px-4 py-3 font-medium">Duration</th>
              <th className="px-4 py-3 text-right font-medium">Price</th>
              <th className="px-4 py-3 text-right font-medium">Joining fee</th>
              <th className="px-4 py-3 text-right font-medium">GST</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {isPending && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-fg-muted">
                  Loading…
                </td>
              </tr>
            )}
            {isError && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-danger">
                  {error.message}
                </td>
              </tr>
            )}
            {data?.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-fg-muted">
                  No plans yet.{canEdit && ' Add your first plan to start selling memberships.'}
                </td>
              </tr>
            )}
            {data?.map((p) => (
              <tr key={p.id} className="border-b border-border last:border-0 hover:bg-muted/50">
                <td className="px-4 py-3">
                  {canEdit ? (
                    <Link
                      href={`/plans/${p.id}`}
                      className="font-medium text-primary hover:underline"
                    >
                      {p.name}
                    </Link>
                  ) : (
                    <span className="font-medium">{p.name}</span>
                  )}
                  {p.description && <p className="text-xs text-fg-muted">{p.description}</p>}
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                  {p.durationDays} days
                  {p.kind === 'PT' && (
                    <span className="block text-xs text-fg-muted">PT · {p.sessions} sessions</span>
                  )}
                </td>
                <td className="px-4 py-3 text-right tabular-nums">{formatINR(p.pricePaise)}</td>
                <td className="px-4 py-3 text-right tabular-nums">
                  {p.joiningFeePaise ? formatINR(p.joiningFeePaise) : '—'}
                </td>
                <td className="px-4 py-3 text-right tabular-nums">{p.taxRateBps / 100}%</td>
                <td className="px-4 py-3">
                  {p.isActive ? <Badge tone="success">On sale</Badge> : <Badge>Retired</Badge>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
