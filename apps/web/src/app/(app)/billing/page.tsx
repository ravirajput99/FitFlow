'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { formatINR, type InvoiceSummaryDto, type Paginated } from '@fitflow/shared';
import { Button, Card, cn } from '@fitflow/ui';
import { InvoiceBadge } from '@/components/invoice-badge';
import { api } from '@/lib/api-client';
import { formatDate } from '@/lib/format';

const FILTERS = [
  { value: 'DUE', label: 'Dues' },
  { value: '', label: 'All' },
  { value: 'PAID', label: 'Paid' },
  { value: 'CANCELLED', label: 'Cancelled' },
] as const;

const PAGE_SIZE = 50;

export default function BillingPage() {
  const [status, setStatus] = useState<(typeof FILTERS)[number]['value']>('DUE');
  const [page, setPage] = useState(1);

  const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
  if (status) params.set('status', status);
  const { data, isPending, isError, error } = useQuery({
    queryKey: ['invoices', { status, page }],
    queryFn: () => api<Paginated<InvoiceSummaryDto>>(`/invoices?${params}`),
    placeholderData: keepPreviousData,
  });
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-semibold">Billing</h1>
        <p className="text-sm text-fg-muted">
          Invoices are created when you sell a membership. Record payments on the invoice.
        </p>
      </div>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Invoice filter">
        {FILTERS.map((f) => (
          <button
            key={f.value}
            role="tab"
            aria-selected={status === f.value}
            onClick={() => {
              setStatus(f.value);
              setPage(1);
            }}
            className={cn(
              'rounded-full border border-border px-3 py-1 text-sm',
              status === f.value ? 'bg-primary text-primary-fg' : 'hover:bg-muted',
            )}
          >
            {f.label}
          </button>
        ))}
      </div>

      <Card className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="border-b border-border text-xs uppercase tracking-wide text-fg-muted">
            <tr>
              <th className="px-4 py-3 font-medium">Invoice</th>
              <th className="px-4 py-3 font-medium">Date</th>
              <th className="px-4 py-3 font-medium">Member</th>
              <th className="px-4 py-3 text-right font-medium">Total</th>
              <th className="px-4 py-3 text-right font-medium">Due</th>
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
            {data?.items.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-fg-muted">
                  {status === 'DUE' ? 'No dues. Everyone has paid.' : 'No invoices here.'}
                </td>
              </tr>
            )}
            {data?.items.map((i) => (
              <tr key={i.id} className="border-b border-border last:border-0 hover:bg-muted/50">
                <td className="px-4 py-3">
                  <Link
                    href={`/billing/${i.id}`}
                    className="font-mono text-xs font-medium text-primary hover:underline"
                  >
                    {i.number}
                  </Link>
                </td>
                <td className="px-4 py-3 whitespace-nowrap">{formatDate(i.issueDate)}</td>
                <td className="px-4 py-3">
                  <Link href={`/members/${i.memberId}`} className="hover:underline">
                    {i.buyerName}
                  </Link>
                </td>
                <td className="px-4 py-3 text-right tabular-nums">{formatINR(i.totalPaise)}</td>
                <td className="px-4 py-3 text-right tabular-nums">
                  {i.duePaise ? formatINR(i.duePaise) : '—'}
                </td>
                <td className="px-4 py-3">
                  <InvoiceBadge status={i.status} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      {pages > 1 && (
        <div className="flex items-center justify-end gap-3 text-sm">
          <Button
            variant="secondary"
            size="sm"
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
          >
            Previous
          </Button>
          <span className="text-fg-muted">
            Page {page} of {pages}
          </span>
          <Button
            variant="secondary"
            size="sm"
            disabled={page >= pages}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </Button>
        </div>
      )}
    </div>
  );
}
