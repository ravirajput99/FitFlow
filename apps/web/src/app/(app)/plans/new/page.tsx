'use client';

import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { PlanDto } from '@fitflow/shared';
import { PlanForm } from '@/components/plan-form';
import { api, apiJson } from '@/lib/api-client';

export default function NewPlanPage() {
  const router = useRouter();
  const queryClient = useQueryClient();

  return (
    <div className="flex flex-col gap-5">
      <div>
        <Link href="/plans" className="text-sm text-fg-muted hover:underline">
          ← Plans
        </Link>
        <h1 className="text-2xl font-semibold">Add plan</h1>
      </div>
      <PlanForm
        submitLabel="Add plan"
        onSubmit={async (values) => {
          await api<PlanDto>('/plans', apiJson('POST', values));
          await queryClient.invalidateQueries({ queryKey: ['plans'] });
          router.push('/plans');
        }}
      />
    </div>
  );
}
