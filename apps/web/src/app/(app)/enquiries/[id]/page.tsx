'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { PERMISSIONS, type LeadDto, type MemberDto } from '@fitflow/shared';
import { Button, Card, CardContent } from '@fitflow/ui';
import { LeadForm } from '@/components/lead-form';
import { api, apiJson } from '@/lib/api-client';
import { useCan } from '@/lib/use-me';

export default function EnquiryPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const can = useCan();
  const queryClient = useQueryClient();
  const [saved, setSaved] = useState(false);

  const {
    data: lead,
    isPending,
    isError,
    error,
  } = useQuery({
    queryKey: ['lead', id],
    queryFn: () => api<LeadDto>(`/leads/${id}`),
  });

  const convert = useMutation({
    mutationFn: () => api<MemberDto>(`/leads/${id}/convert`, { method: 'POST' }),
    onSuccess: async (member) => {
      await queryClient.invalidateQueries({ queryKey: ['leads'] });
      router.push(`/members/${member.id}`);
    },
  });

  if (isPending) return <p className="text-fg-muted">Loading…</p>;
  if (isError) return <p className="text-danger">{error.message}</p>;

  const canConvert =
    !lead.memberId && can(PERMISSIONS.LEADS_WRITE) && can(PERMISSIONS.MEMBERS_WRITE);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/enquiries" className="text-sm text-fg-muted hover:underline">
            ← Enquiries
          </Link>
          <h1 className="text-2xl font-semibold">{lead.name}</h1>
        </div>
        {canConvert && (
          <Button disabled={convert.isPending} onClick={() => convert.mutate()}>
            {convert.isPending ? 'Creating member…' : 'Convert to member'}
          </Button>
        )}
        {lead.memberId && (
          <Link href={`/members/${lead.memberId}`} className="text-sm text-primary hover:underline">
            Joined: open member →
          </Link>
        )}
      </div>
      {convert.isError && <p className="text-sm text-danger">{convert.error.message}</p>}
      {saved && (
        <p role="status" className="rounded-md bg-success/10 px-3 py-2 text-sm text-success">
          Changes saved.
        </p>
      )}

      <Card>
        <CardContent className="pt-5">
          {can(PERMISSIONS.LEADS_WRITE) ? (
            <LeadForm
              key={lead.updatedAt}
              lead={lead}
              submitLabel="Save changes"
              onSubmit={async (values) => {
                setSaved(false);
                const updated = await api<LeadDto>(`/leads/${id}`, apiJson('PATCH', values));
                queryClient.setQueryData(['lead', id], updated);
                await queryClient.invalidateQueries({ queryKey: ['leads'] });
                setSaved(true);
              }}
            />
          ) : (
            <p className="text-sm text-fg-muted">You can view enquiries but not change them.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
