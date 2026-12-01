'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import type { PlanDto } from '@fitflow/shared';
import { PlanForm } from '@/components/plan-form';
import { api, apiJson } from '@/lib/api-client';

export default function PlanPage() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const [saved, setSaved] = useState(false);

  const {
    data: plan,
    isPending,
    isError,
    error,
  } = useQuery({
    queryKey: ['plan', id],
    queryFn: () => api<PlanDto>(`/plans/${id}`),
  });

  if (isPending) return <p className="text-fg-muted">Loading…</p>;
  if (isError) return <p className="text-danger">{error.message}</p>;

  return (
    <div className="flex flex-col gap-5">
      <div>
        <Link href="/plans" className="text-sm text-fg-muted hover:underline">
          ← Plans
        </Link>
        <h1 className="text-2xl font-semibold">{plan.name}</h1>
        <p className="text-sm text-fg-muted">
          Changes apply to new sales only. Memberships already sold keep their price.
        </p>
      </div>
      {saved && (
        <p role="status" className="rounded-md bg-success/10 px-3 py-2 text-sm text-success">
          Changes saved.
        </p>
      )}
      <PlanForm
        key={plan.updatedAt}
        plan={plan}
        submitLabel="Save changes"
        onSubmit={async (values) => {
          setSaved(false);
          const updated = await api<PlanDto>(`/plans/${id}`, apiJson('PATCH', values));
          queryClient.setQueryData(['plan', id], updated);
          await queryClient.invalidateQueries({ queryKey: ['plans'] });
          setSaved(true);
        }}
      />
    </div>
  );
}
