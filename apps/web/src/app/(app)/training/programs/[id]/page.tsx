'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { PERMISSIONS, type ProgramDto } from '@fitflow/shared';
import { Badge, Button } from '@fitflow/ui';
import { ProgramForm } from '@/components/program-form';
import { ProgramView } from '@/components/program-view';
import { api, apiJson } from '@/lib/api-client';
import { useCan } from '@/lib/use-me';

export default function ProgramPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const can = useCan();
  const { data, isPending, isError, error } = useQuery({
    queryKey: ['program', id],
    queryFn: () => api<ProgramDto>(`/programs/${id}`),
  });
  const back = data?.memberId ? `/members/${data.memberId}` : '/training';
  const remove = useMutation({
    mutationFn: () => api<void>(`/programs/${id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['programs'] });
      router.push(back);
    },
  });

  if (isPending) return <p className="text-fg-muted">Loading…</p>;
  if (isError) return <p className="text-danger">{error.message}</p>;
  const canWrite = can(PERMISSIONS.TRAINING_WRITE);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href={back} className="text-sm text-fg-muted hover:underline">
            ← {data.memberId ? 'Member' : 'Training'}
          </Link>
          <h1 className="text-2xl font-semibold">
            {data.name} {data.memberId && !data.isActive && <Badge tone="neutral">Replaced</Badge>}
          </h1>
          <p className="text-sm text-fg-muted">
            {data.kind === 'WORKOUT' ? 'Workout' : 'Diet'} {data.memberId ? 'plan' : 'template'}
            {data.createdByName && ` · by ${data.createdByName}`}
          </p>
        </div>
        {canWrite && (
          <Button
            variant="secondary"
            className="text-danger"
            disabled={remove.isPending}
            onClick={() => {
              if (window.confirm(`Delete ${data.name}?`)) remove.mutate();
            }}
          >
            <Trash2 size={16} aria-hidden /> Delete
          </Button>
        )}
      </div>
      {remove.isError && <p className="text-sm text-danger">{remove.error.message}</p>}

      {canWrite ? (
        <ProgramForm
          key={data.updatedAt}
          kind={data.kind}
          from={data}
          submitLabel="Save changes"
          onSubmit={async (values) => {
            const updated = await api<ProgramDto>(`/programs/${id}`, apiJson('PUT', values));
            queryClient.setQueryData(['program', id], updated);
            await queryClient.invalidateQueries({ queryKey: ['programs'] });
          }}
        />
      ) : (
        <ProgramView program={data} />
      )}
    </div>
  );
}
