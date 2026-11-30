'use client';

import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  LEAD_SOURCE_LABELS,
  LEAD_STATUS_LABELS,
  PERMISSIONS,
  type LeadDto,
  type Paginated,
} from '@fitflow/shared';
import { Badge, Card, CardContent, CardHeader, CardTitle, Input, cn } from '@fitflow/ui';
import { LeadForm } from '@/components/lead-form';
import { api, apiJson } from '@/lib/api-client';
import { formatDate, formatPhone } from '@/lib/format';
import { useCan } from '@/lib/use-me';

const VIEWS = [
  { value: 'due', label: 'Follow-up due' },
  { value: 'open', label: 'Open' },
  { value: 'won', label: 'Joined' },
  { value: 'lost', label: 'Lost' },
  { value: 'all', label: 'All' },
] as const;

export default function EnquiriesPage() {
  const can = useCan();
  const queryClient = useQueryClient();
  const [view, setView] = useState<(typeof VIEWS)[number]['value']>('due');
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const params = new URLSearchParams({ view, pageSize: '100' });
  if (debounced) params.set('search', debounced);
  const { data, isPending, isError, error } = useQuery({
    queryKey: ['leads', { view, search: debounced }],
    queryFn: () => api<Paginated<LeadDto>>(`/leads?${params}`),
    placeholderData: keepPreviousData,
  });

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-semibold">Enquiries</h1>
        <p className="text-sm text-fg-muted">
          People interested in joining, and when to call them back.
        </p>
      </div>

      {can(PERMISSIONS.LEADS_WRITE) && (
        <Card>
          <CardHeader>
            <CardTitle>New enquiry</CardTitle>
          </CardHeader>
          <CardContent>
            <LeadForm
              submitLabel="Add enquiry"
              onSubmit={async (values) => {
                await api<LeadDto>('/leads', apiJson('POST', values));
                await queryClient.invalidateQueries({ queryKey: ['leads'] });
              }}
            />
          </CardContent>
        </Card>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {VIEWS.map((v) => (
          <button
            key={v.value}
            aria-pressed={view === v.value}
            onClick={() => setView(v.value)}
            className={cn(
              'rounded-full border border-border px-3 py-1 text-sm',
              view === v.value ? 'bg-primary text-primary-fg' : 'hover:bg-muted',
            )}
          >
            {v.label}
          </button>
        ))}
        <Input
          type="search"
          aria-label="Search enquiries"
          placeholder="Search name or mobile"
          className="ml-auto max-w-xs"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <Card className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="border-b border-border text-xs uppercase tracking-wide text-fg-muted">
            <tr>
              <th className="px-4 py-3 font-medium">Name</th>
              <th className="px-4 py-3 font-medium">Mobile</th>
              <th className="px-4 py-3 font-medium">Source</th>
              <th className="px-4 py-3 font-medium">Follow-up</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {(isPending || isError || data?.items.length === 0) && (
              <tr>
                <td
                  colSpan={5}
                  className={cn('px-4 py-8 text-center', isError ? 'text-danger' : 'text-fg-muted')}
                >
                  {isPending ? 'Loading…' : isError ? error.message : 'Nothing here.'}
                </td>
              </tr>
            )}
            {data?.items.map((l) => (
              <tr key={l.id} className="border-b border-border last:border-0 hover:bg-muted/50">
                <td className="px-4 py-3">
                  <Link
                    href={`/enquiries/${l.id}`}
                    className="font-medium text-primary hover:underline"
                  >
                    {l.name}
                  </Link>
                  {l.interest && <p className="text-xs text-fg-muted">{l.interest}</p>}
                </td>
                <td className="px-4 py-3 whitespace-nowrap">{formatPhone(l.phone)}</td>
                <td className="px-4 py-3">{LEAD_SOURCE_LABELS[l.source]}</td>
                <td className="px-4 py-3 whitespace-nowrap">{formatDate(l.followUpOn)}</td>
                <td className="px-4 py-3">
                  <Badge
                    tone={
                      l.status === 'WON' ? 'success' : l.status === 'LOST' ? 'neutral' : 'warning'
                    }
                  >
                    {LEAD_STATUS_LABELS[l.status]}
                  </Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      {data && data.total > data.items.length && (
        <p className="text-sm text-fg-muted">
          Showing the first {data.items.length} of {data.total}. Use search to find the rest.
        </p>
      )}
    </div>
  );
}
