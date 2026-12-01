'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import {
  MEASUREMENT_FIELDS,
  MEASUREMENT_LABELS,
  PERMISSIONS,
  measurementCreateSchema,
  type MeasurementDto,
  type Paginated,
  type ProgramDto,
} from '@fitflow/shared';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Field,
  Input,
  buttonVariants,
} from '@fitflow/ui';
import { api, apiJson } from '@/lib/api-client';
import { formatDate } from '@/lib/format';
import { applyServerErrors } from '@/lib/form-errors';
import { useCan } from '@/lib/use-me';
import { ProgramView } from './program-view';

/** The member's current workout and diet, with links to give a new one. */
export function PlansCard({ memberId, readOnly }: { memberId: string; readOnly: boolean }) {
  const can = useCan();
  const { data, isPending, isError, error } = useQuery({
    queryKey: ['programs', 'member', memberId],
    queryFn: () => api<Paginated<ProgramDto>>(`/programs?memberId=${memberId}&pageSize=50`),
  });
  const canWrite = can(PERMISSIONS.TRAINING_WRITE) && !readOnly;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Workout and diet</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-5 sm:grid-cols-2">
        {isPending && <p className="text-fg-muted">Loading…</p>}
        {isError && <p className="text-danger">{error.message}</p>}
        {data &&
          (['WORKOUT', 'DIET'] as const).map((kind) => {
            const current = data.items.find((p) => p.kind === kind && p.isActive);
            const noun = kind === 'WORKOUT' ? 'workout' : 'diet';
            return (
              <section key={kind} className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-semibold capitalize">{noun}</h2>
                  {canWrite && (
                    <Link
                      href={`/training/programs/new?kind=${kind}&memberId=${memberId}`}
                      className={buttonVariants({ variant: 'secondary', size: 'sm' })}
                    >
                      {current ? `New ${noun} plan` : `Give a ${noun} plan`}
                    </Link>
                  )}
                </div>
                {current ? (
                  <>
                    <p className="text-sm">
                      <Link
                        href={`/training/programs/${current.id}`}
                        className="font-medium text-primary hover:underline"
                      >
                        {current.name}
                      </Link>{' '}
                      <span className="text-fg-muted">since {formatDate(current.createdAt)}</span>
                    </p>
                    <details>
                      <summary className="cursor-pointer text-sm text-fg-muted">Show plan</summary>
                      <div className="mt-2">
                        <ProgramView program={current} />
                      </div>
                    </details>
                  </>
                ) : (
                  <p className="text-sm text-fg-muted">No {noun} plan yet.</p>
                )}
              </section>
            );
          })}
      </CardContent>
    </Card>
  );
}

type FormInput = z.input<typeof measurementCreateSchema>;
type FormValues = z.output<typeof measurementCreateSchema>;

const SHOWN = [
  'weightKg',
  'bmi',
  'bodyFatPct',
  'waistCm',
  'chestCm',
  'hipsCm',
  'armCm',
  'thighCm',
] as const;
const SHORT: Record<(typeof SHOWN)[number], string> = {
  weightKg: 'Weight',
  bmi: 'BMI',
  bodyFatPct: 'Fat %',
  waistCm: 'Waist',
  chestCm: 'Chest',
  hipsCm: 'Hips',
  armCm: 'Arm',
  thighCm: 'Thigh',
};

/** Body measurements over time, newest first, and a form to add today's. */
export function ProgressCard({ memberId, readOnly }: { memberId: string; readOnly: boolean }) {
  const can = useCan();
  const queryClient = useQueryClient();
  const key = ['measurements', memberId];
  const { data, isPending, isError, error } = useQuery({
    queryKey: key,
    queryFn: () => api<MeasurementDto[]>(`/members/${memberId}/measurements`),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api<void>(`/measurements/${id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key }),
  });

  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormInput, unknown, FormValues>({ resolver: zodResolver(measurementCreateSchema) });
  const submit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await api<MeasurementDto>(`/members/${memberId}/measurements`, apiJson('POST', values));
      reset();
      await queryClient.invalidateQueries({ queryKey: key });
    } catch (err) {
      setFormError(applyServerErrors(err, setError));
    }
  });

  const canWrite = can(PERMISSIONS.TRAINING_WRITE) && !readOnly;
  const withWeight = data?.filter((m) => m.weightKg !== null) ?? [];
  const change =
    withWeight.length > 1 ? withWeight[0]!.weightKg! - withWeight.at(-1)!.weightKg! : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Progress</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {change !== null && (
          <p className="text-sm">
            Weight {change > 0 ? 'up' : 'down'} <strong>{Math.abs(change).toFixed(1)} kg</strong>{' '}
            since {formatDate(withWeight.at(-1)!.date)}.
          </p>
        )}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="border-b border-border text-xs uppercase tracking-wide text-fg-muted">
              <tr>
                <th className="py-2 pr-3 font-medium">Date</th>
                {SHOWN.map((f) => (
                  <th key={f} className="py-2 pr-3 font-medium">
                    {SHORT[f]}
                  </th>
                ))}
                <th className="py-2 font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {(isPending || isError || data?.length === 0) && (
                <tr>
                  <td colSpan={SHOWN.length + 2} className="py-4 text-center text-fg-muted">
                    {isPending ? 'Loading…' : isError ? error.message : 'No measurements yet.'}
                  </td>
                </tr>
              )}
              {data?.map((m) => (
                <tr key={m.id} className="border-b border-border last:border-0">
                  <td className="py-2 pr-3 whitespace-nowrap" title={m.notes ?? undefined}>
                    {formatDate(m.date)}
                  </td>
                  {SHOWN.map((f) => (
                    <td key={f} className="py-2 pr-3">
                      {m[f] ?? '–'}
                    </td>
                  ))}
                  <td className="py-2 text-right">
                    {canWrite && (
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Delete the entry of ${formatDate(m.date)}`}
                        disabled={remove.isPending}
                        onClick={() => {
                          if (window.confirm('Delete this entry?')) remove.mutate(m.id);
                        }}
                      >
                        <Trash2 size={14} />
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {canWrite && (
          <form onSubmit={submit} noValidate className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <Field id="m-date" label="Date" error={errors.date?.message}>
              <Input id="m-date" type="date" {...register('date')} />
            </Field>
            {MEASUREMENT_FIELDS.map((f) => (
              <Field key={f} id={`m-${f}`} label={MEASUREMENT_LABELS[f]} error={errors[f]?.message}>
                <Input id={`m-${f}`} inputMode="decimal" {...register(f)} />
              </Field>
            ))}
            <Field
              id="m-notes"
              label="Notes"
              error={errors.notes?.message}
              className="col-span-2 sm:col-span-4"
            >
              <Input id="m-notes" {...register('notes')} />
            </Field>
            <div className="col-span-2 flex items-end justify-end sm:col-span-1">
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? 'Saving…' : 'Add entry'}
              </Button>
            </div>
            {formError && (
              <p className="col-span-2 text-sm text-danger sm:col-span-5">{formError}</p>
            )}
          </form>
        )}
      </CardContent>
    </Card>
  );
}
