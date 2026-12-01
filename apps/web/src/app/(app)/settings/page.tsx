'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { GymDto } from '@fitflow/shared';
import { BranchesCard } from '@/components/branches-card';
import { GymSettingsForm } from '@/components/gym-settings-form';
import { api, apiJson } from '@/lib/api-client';

export default function SettingsPage() {
  const queryClient = useQueryClient();
  const {
    data: gym,
    isPending,
    isError,
    error,
  } = useQuery({
    queryKey: ['gym'],
    queryFn: () => api<GymDto>('/gym'),
  });

  if (isPending) return <p className="text-fg-muted">Loading…</p>;
  if (isError) return <p className="text-danger">{error.message}</p>;

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-semibold">Settings</h1>
        <p className="text-sm text-fg-muted">
          Gym ID <span className="font-mono">{gym.slug}</span> (staff use this to log in)
        </p>
      </div>
      <GymSettingsForm
        gym={gym}
        onSubmit={async (values) => {
          const updated = await api<GymDto>('/gym', apiJson('PATCH', values));
          queryClient.setQueryData(['gym'], updated);
          // The header shows the gym name.
          await queryClient.invalidateQueries({ queryKey: ['me'] });
        }}
      />
      <BranchesCard />
    </div>
  );
}
