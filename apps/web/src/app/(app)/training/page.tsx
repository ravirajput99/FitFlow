'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import {
  MUSCLE_GROUPS,
  MUSCLE_GROUP_LABELS,
  PERMISSIONS,
  exerciseUpdateSchema,
  type ExerciseDto,
  type Paginated,
  type ProgramDto,
} from '@fitflow/shared';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Field,
  Input,
  Select,
  Textarea,
  buttonVariants,
  cn,
} from '@fitflow/ui';
import { api, apiJson } from '@/lib/api-client';
import { formatDate } from '@/lib/format';
import { applyServerErrors } from '@/lib/form-errors';
import { useCan } from '@/lib/use-me';

const TABS = [
  { value: 'exercises', label: 'Exercises' },
  { value: 'WORKOUT', label: 'Workout templates' },
  { value: 'DIET', label: 'Diet templates' },
] as const;

export default function TrainingPage() {
  const [tab, setTab] = useState<(typeof TABS)[number]['value']>('exercises');
  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-semibold">Training</h1>
        <p className="text-sm text-fg-muted">
          Your exercise library and ready-made plans. Give a member a plan from their page.
        </p>
      </div>
      <div className="flex flex-wrap gap-2" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.value}
            role="tab"
            aria-selected={tab === t.value}
            onClick={() => setTab(t.value)}
            className={cn(
              'rounded-full border border-border px-3 py-1 text-sm',
              tab === t.value ? 'bg-primary text-primary-fg' : 'hover:bg-muted',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'exercises' ? <Exercises /> : <Templates kind={tab} />}
    </div>
  );
}

function Templates({ kind }: { kind: 'WORKOUT' | 'DIET' }) {
  const can = useCan();
  const { data, isPending, isError, error } = useQuery({
    queryKey: ['programs', 'templates', kind],
    queryFn: () => api<Paginated<ProgramDto>>(`/programs?kind=${kind}&pageSize=100`),
  });
  const noun = kind === 'WORKOUT' ? 'workout' : 'diet';
  return (
    <div className="flex flex-col gap-3">
      {can(PERMISSIONS.TRAINING_WRITE) && (
        <div>
          <Link href={`/training/programs/new?kind=${kind}`} className={buttonVariants()}>
            New {noun} template
          </Link>
        </div>
      )}
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[480px] text-left text-sm">
          <thead className="border-b border-border text-xs uppercase tracking-wide text-fg-muted">
            <tr>
              <th className="px-4 py-3 font-medium">Name</th>
              <th className="px-4 py-3 font-medium">{kind === 'WORKOUT' ? 'Days' : 'Meals'}</th>
              <th className="px-4 py-3 font-medium">Last changed</th>
            </tr>
          </thead>
          <tbody>
            {(isPending || isError || data?.items.length === 0) && (
              <tr>
                <td
                  colSpan={3}
                  className={cn('px-4 py-8 text-center', isError ? 'text-danger' : 'text-fg-muted')}
                >
                  {isPending ? 'Loading…' : isError ? error.message : `No ${noun} templates yet.`}
                </td>
              </tr>
            )}
            {data?.items.map((p) => (
              <tr key={p.id} className="border-b border-border last:border-0 hover:bg-muted/50">
                <td className="px-4 py-3">
                  <Link
                    href={`/training/programs/${p.id}`}
                    className="font-medium text-primary hover:underline"
                  >
                    {p.name}
                  </Link>
                </td>
                <td className="px-4 py-3">
                  {p.kind === 'WORKOUT' ? p.content.days.length : p.content.meals.length}
                </td>
                <td className="px-4 py-3">{formatDate(p.updatedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

function Exercises() {
  const can = useCan();
  const queryClient = useQueryClient();
  const [group, setGroup] = useState('');
  const [status, setStatus] = useState<'active' | 'inactive'>('active');
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [editing, setEditing] = useState<ExerciseDto | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const params = new URLSearchParams({ pageSize: '100', status });
  if (group) params.set('muscleGroup', group);
  if (debounced) params.set('search', debounced);
  const { data, isPending, isError, error } = useQuery({
    queryKey: ['exercises', { group, status, search: debounced }],
    queryFn: () => api<Paginated<ExerciseDto>>(`/exercises?${params}`),
    placeholderData: keepPreviousData,
  });

  const starter = useMutation({
    mutationFn: () => api<{ added: number }>('/exercises/starter', { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['exercises'] }),
  });
  const toggle = useMutation({
    mutationFn: (e: ExerciseDto) =>
      api<ExerciseDto>(`/exercises/${e.id}`, apiJson('PATCH', { isActive: !e.isActive })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['exercises'] }),
  });

  const canWrite = can(PERMISSIONS.TRAINING_WRITE);
  return (
    <div className="flex flex-col gap-4">
      {canWrite && (
        <ExerciseForm
          key={editing?.id ?? 'new'}
          exercise={editing}
          onDone={() => setEditing(null)}
        />
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Select
          aria-label="Muscle group"
          className="w-auto"
          value={group}
          onChange={(e) => setGroup(e.target.value)}
        >
          <option value="">All muscle groups</option>
          {MUSCLE_GROUPS.map((g) => (
            <option key={g} value={g}>
              {MUSCLE_GROUP_LABELS[g]}
            </option>
          ))}
        </Select>
        <Select
          aria-label="Status"
          className="w-auto"
          value={status}
          onChange={(e) => setStatus(e.target.value as 'active' | 'inactive')}
        >
          <option value="active">In use</option>
          <option value="inactive">Retired</option>
        </Select>
        <Input
          type="search"
          aria-label="Search exercises"
          placeholder="Search"
          className="max-w-xs"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {canWrite && (
          <Button
            variant="secondary"
            className="ml-auto"
            disabled={starter.isPending}
            onClick={() => starter.mutate()}
          >
            Add common exercises
          </Button>
        )}
      </div>
      {starter.data && (
        <p role="status" className="text-sm text-success">
          Added {starter.data.added} exercise{starter.data.added === 1 ? '' : 's'}.
        </p>
      )}
      {toggle.isError && <p className="text-sm text-danger">{toggle.error.message}</p>}

      <Card className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-left text-sm">
          <thead className="border-b border-border text-xs uppercase tracking-wide text-fg-muted">
            <tr>
              <th className="px-4 py-3 font-medium">Exercise</th>
              <th className="px-4 py-3 font-medium">Muscle group</th>
              <th className="px-4 py-3 font-medium">Equipment</th>
              <th className="px-4 py-3 font-medium">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {(isPending || isError || data?.items.length === 0) && (
              <tr>
                <td
                  colSpan={4}
                  className={cn('px-4 py-8 text-center', isError ? 'text-danger' : 'text-fg-muted')}
                >
                  {isPending
                    ? 'Loading…'
                    : isError
                      ? error.message
                      : 'No exercises. "Add common exercises" gives you a starter set.'}
                </td>
              </tr>
            )}
            {data?.items.map((e) => (
              <tr key={e.id} className="border-b border-border last:border-0">
                <td className="px-4 py-3">
                  <span className="font-medium">{e.name}</span>{' '}
                  {e.videoUrl && (
                    <a
                      href={e.videoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-primary hover:underline"
                    >
                      video
                    </a>
                  )}
                  {!e.isActive && <Badge tone="neutral">Retired</Badge>}
                </td>
                <td className="px-4 py-3">{MUSCLE_GROUP_LABELS[e.muscleGroup]}</td>
                <td className="px-4 py-3">{e.equipment}</td>
                <td className="px-4 py-3 text-right whitespace-nowrap">
                  {canWrite && (
                    <div className="flex justify-end gap-2">
                      <Button variant="ghost" size="sm" onClick={() => setEditing(e)}>
                        Edit
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={toggle.isPending}
                        onClick={() => toggle.mutate(e)}
                      >
                        {e.isActive ? 'Retire' : 'Restore'}
                      </Button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      {data && data.total > data.items.length && (
        <p className="text-sm text-fg-muted">
          Showing the first {data.items.length} of {data.total}. Use search or a muscle group.
        </p>
      )}
    </div>
  );
}

/** PATCH rules for both add and edit (blank = clear), like the member form. */
type FormInput = z.input<typeof exerciseUpdateSchema>;
type FormValues = z.output<typeof exerciseUpdateSchema>;

function ExerciseForm({ exercise, onDone }: { exercise: ExerciseDto | null; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormInput, unknown, FormValues>({
    resolver: zodResolver(exerciseUpdateSchema),
    defaultValues: {
      name: exercise?.name ?? '',
      muscleGroup: exercise?.muscleGroup ?? 'CHEST',
      equipment: exercise?.equipment ?? '',
      videoUrl: exercise?.videoUrl ?? '',
      instructions: exercise?.instructions ?? '',
    },
  });

  const submit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await api<ExerciseDto>(
        exercise ? `/exercises/${exercise.id}` : '/exercises',
        apiJson(exercise ? 'PATCH' : 'POST', values),
      );
      reset();
      onDone();
      await queryClient.invalidateQueries({ queryKey: ['exercises'] });
    } catch (err) {
      setFormError(applyServerErrors(err, setError));
    }
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>{exercise ? `Edit ${exercise.name}` : 'Add an exercise'}</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} noValidate className="grid gap-3 sm:grid-cols-2">
          <Field id="ex-name" label="Name *" error={errors.name?.message}>
            <Input id="ex-name" aria-invalid={!!errors.name} {...register('name')} />
          </Field>
          <Field id="ex-group" label="Muscle group" error={errors.muscleGroup?.message}>
            <Select id="ex-group" {...register('muscleGroup')}>
              {MUSCLE_GROUPS.map((g) => (
                <option key={g} value={g}>
                  {MUSCLE_GROUP_LABELS[g]}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="ex-equipment" label="Equipment" error={errors.equipment?.message}>
            <Input id="ex-equipment" {...register('equipment')} />
          </Field>
          <Field id="ex-video" label="Video link" error={errors.videoUrl?.message}>
            <Input id="ex-video" type="url" placeholder="https://" {...register('videoUrl')} />
          </Field>
          <Field
            id="ex-instructions"
            label="How to do it"
            error={errors.instructions?.message}
            className="sm:col-span-2"
          >
            <Textarea id="ex-instructions" rows={2} {...register('instructions')} />
          </Field>
          {formError && <p className="text-sm text-danger sm:col-span-2">{formError}</p>}
          <div className="flex justify-end gap-2 sm:col-span-2">
            {exercise && (
              <Button type="button" variant="ghost" onClick={onDone}>
                Cancel
              </Button>
            )}
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Saving…' : exercise ? 'Save' : 'Add exercise'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
