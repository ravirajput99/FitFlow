'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import type { MemberDto, Paginated, ProgramDto } from '@fitflow/shared';
import { Select } from '@fitflow/ui';
import { ProgramForm } from '@/components/program-form';
import { api, apiJson } from '@/lib/api-client';

/**
 * New template (`?kind=WORKOUT`), or a plan for one member (`&memberId=…`), optionally
 * started from a template (`&from=<template id>`).
 */
function NewProgram() {
  const params = useSearchParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const kind = params.get('kind') === 'DIET' ? 'DIET' : 'WORKOUT';
  const memberId = params.get('memberId');
  const from = params.get('from');

  const member = useQuery({
    queryKey: ['member', memberId],
    queryFn: () => api<MemberDto>(`/members/${memberId}`),
    enabled: !!memberId,
  });
  const templates = useQuery({
    queryKey: ['programs', 'templates', kind],
    queryFn: () => api<Paginated<ProgramDto>>(`/programs?kind=${kind}&pageSize=100`),
    enabled: !!memberId,
  });
  const template = useQuery({
    queryKey: ['program', from],
    queryFn: () => api<ProgramDto>(`/programs/${from}`),
    enabled: !!from,
  });

  const noun = kind === 'WORKOUT' ? 'workout' : 'diet';
  const back = memberId ? `/members/${memberId}` : '/training';
  if (from && template.isPending) return <p className="text-fg-muted">Loading…</p>;

  return (
    <div className="flex flex-col gap-5">
      <div>
        <Link href={back} className="text-sm text-fg-muted hover:underline">
          ← {memberId ? (member.data?.fullName ?? 'Member') : 'Training'}
        </Link>
        <h1 className="text-2xl font-semibold">
          {memberId
            ? `New ${noun} plan for ${member.data?.fullName ?? '…'}`
            : `New ${noun} template`}
        </h1>
        {memberId && (
          <p className="text-sm text-fg-muted">It replaces their current {noun} plan.</p>
        )}
      </div>

      {memberId && !!templates.data?.items.length && (
        <Select
          aria-label="Start from a template"
          className="max-w-sm"
          value={from ?? ''}
          onChange={(e) => {
            const next = new URLSearchParams(params);
            if (e.target.value) next.set('from', e.target.value);
            else next.delete('from');
            router.replace(`?${next}`);
          }}
        >
          <option value="">Start blank</option>
          {templates.data.items.map((t) => (
            <option key={t.id} value={t.id}>
              Start from: {t.name}
            </option>
          ))}
        </Select>
      )}

      <ProgramForm
        key={from ?? 'blank'}
        kind={kind}
        from={template.data}
        submitLabel={memberId ? `Give ${noun} plan` : 'Save template'}
        onSubmit={async (values) => {
          await api<ProgramDto>('/programs', apiJson('POST', { ...values, memberId }));
          await queryClient.invalidateQueries({ queryKey: ['programs'] });
          router.push(back);
        }}
      />
    </div>
  );
}

export default function NewProgramPage() {
  return (
    <Suspense>
      <NewProgram />
    </Suspense>
  );
}
