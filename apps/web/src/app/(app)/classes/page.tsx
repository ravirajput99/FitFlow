'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import type { z } from 'zod';
import {
  PERMISSIONS,
  WEEKDAY_LABELS,
  classUpdateSchema,
  todayIn,
  type ClassBookingDto,
  type ClassDto,
  type ClassSessionDto,
  type MemberDto,
  type Paginated,
  type TrainerOption,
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
  cn,
} from '@fitflow/ui';
import { api, apiJson } from '@/lib/api-client';
import { applyServerErrors } from '@/lib/form-errors';
import { useCan } from '@/lib/use-me';

const days = (d: number[]) =>
  d.length === 7 ? 'Every day' : d.map((x) => WEEKDAY_LABELS[x]).join(', ');

export default function ClassesPage() {
  const can = useCan();
  // The browser's date is fine for a default; the API checks the gym's own date.
  const [date, setDate] = useState(() => todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone));
  const { data, isPending, isError, error } = useQuery({
    queryKey: ['class-schedule', date],
    queryFn: () => api<ClassSessionDto[]>(`/classes/schedule?date=${date}`),
  });

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-semibold">Classes</h1>
        <p className="text-sm text-fg-muted">
          Book members into group classes. When a class is full, new bookings join the waitlist and
          move up when someone cancels.
        </p>
      </div>

      <div className="flex items-center gap-2">
        <label htmlFor="day" className="text-sm font-medium">
          Day
        </label>
        <Input
          id="day"
          type="date"
          className="w-auto"
          value={date}
          onChange={(e) => e.target.value && setDate(e.target.value)}
        />
      </div>

      {isPending && <p className="text-fg-muted">Loading…</p>}
      {isError && <p className="text-danger">{error.message}</p>}
      {data?.length === 0 && <p className="text-fg-muted">No classes on this day.</p>}
      <div className="grid gap-3 md:grid-cols-2">
        {data?.map((s) => (
          <Session key={s.classId} session={s} />
        ))}
      </div>

      {can(PERMISSIONS.CLASSES_WRITE) && <Timetable />}
    </div>
  );
}

function Session({ session: s }: { session: ClassSessionDto }) {
  const can = useCan();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const rosterKey = ['class-roster', s.classId, s.date];
  const roster = useQuery({
    queryKey: rosterKey,
    queryFn: () => api<ClassBookingDto[]>(`/classes/${s.classId}/bookings?date=${s.date}`),
    enabled: open,
  });
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: rosterKey }),
      queryClient.invalidateQueries({ queryKey: ['class-schedule', s.date] }),
    ]);
  const cancel = useMutation({
    mutationFn: (id: string) =>
      api<ClassBookingDto>(`/class-bookings/${id}/cancel`, { method: 'POST' }),
    onSuccess: refresh,
  });
  const full = s.booked >= s.capacity;

  return (
    <Card>
      <CardContent className="flex flex-col gap-3 pt-5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="font-semibold">
              {s.startTime} · {s.name}
            </div>
            <div className="text-sm text-fg-muted">
              {s.durationMin} min{s.trainerName && ` · ${s.trainerName}`}
            </div>
          </div>
          <Badge tone={full ? 'warning' : 'success'}>
            {s.booked}/{s.capacity}
            {s.waitlisted > 0 && ` · ${s.waitlisted} waiting`}
          </Badge>
        </div>
        <Button variant="secondary" size="sm" onClick={() => setOpen((v) => !v)}>
          {open ? 'Hide bookings' : 'Bookings'}
        </Button>
        {open && (
          <>
            {roster.data?.length === 0 && <p className="text-sm text-fg-muted">No bookings.</p>}
            <ul className="flex flex-col gap-1 text-sm">
              {roster.data?.map((b) => (
                <li key={b.id} className="flex items-center gap-2">
                  <span className="font-mono text-xs">{b.memberCode}</span>
                  <span className="flex-1">{b.memberName}</span>
                  {b.status === 'WAITLIST' && <Badge tone="neutral">Waitlist</Badge>}
                  {can(PERMISSIONS.CLASSES_WRITE) && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-danger"
                      disabled={cancel.isPending}
                      onClick={() => cancel.mutate(b.id)}
                    >
                      Cancel
                    </Button>
                  )}
                </li>
              ))}
            </ul>
            {cancel.isError && <p className="text-sm text-danger">{cancel.error.message}</p>}
            {can(PERMISSIONS.CLASSES_WRITE) && <BookMember session={s} onBooked={refresh} />}
          </>
        )}
      </CardContent>
    </Card>
  );
}

/** Find a member by name, code or mobile and book them into this session. */
function BookMember({
  session: s,
  onBooked,
}: {
  session: ClassSessionDto;
  onBooked: () => Promise<unknown>;
}) {
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);
  const found = useQuery({
    queryKey: ['members', { search: debounced, pageSize: 5 }],
    queryFn: () =>
      api<Paginated<MemberDto>>(`/members?pageSize=5&search=${encodeURIComponent(debounced)}`),
    enabled: debounced.length >= 2,
  });
  const book = useMutation({
    mutationFn: (memberId: string) =>
      api<ClassBookingDto>(
        `/classes/${s.classId}/bookings`,
        apiJson('POST', { memberId, date: s.date }),
      ),
    onSuccess: async () => {
      setSearch('');
      await onBooked();
    },
  });

  return (
    <div className="flex flex-col gap-2 border-t border-border pt-3">
      <Input
        type="search"
        aria-label="Find a member to book"
        placeholder="Book a member: name, code or mobile"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      {found.data?.items.map((m) => (
        <button
          key={m.id}
          className="flex items-center gap-2 rounded-md px-2 py-1 text-left text-sm hover:bg-muted"
          disabled={book.isPending}
          onClick={() => book.mutate(m.id)}
        >
          <span className="font-mono text-xs">{m.memberCode}</span>
          {m.fullName}
          <span className="ml-auto text-primary">Book</span>
        </button>
      ))}
      {book.isError && <p className="text-sm text-danger">{book.error.message}</p>}
    </div>
  );
}

function Timetable() {
  const [editing, setEditing] = useState<ClassDto | null>(null);
  const { data } = useQuery({ queryKey: ['classes'], queryFn: () => api<ClassDto[]>('/classes') });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Timetable</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <ul className="divide-y divide-border rounded-md border border-border text-sm">
          {data?.length === 0 && <li className="px-4 py-3 text-fg-muted">No classes yet.</li>}
          {data?.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
              <span className="font-medium">{c.name}</span>
              <span className="text-fg-muted">
                {days(c.daysOfWeek)} · {c.startTime} · {c.durationMin} min · {c.capacity} places
                {c.trainerName && ` · ${c.trainerName}`}
              </span>
              {!c.isActive && <Badge tone="neutral">Stopped</Badge>}
              <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setEditing(c)}>
                Edit
              </Button>
            </li>
          ))}
        </ul>
        <ClassForm key={editing?.id ?? 'new'} cls={editing} onDone={() => setEditing(null)} />
      </CardContent>
    </Card>
  );
}

/** PATCH rules for add and edit (blank = clear), like the other forms. */
type FormInput = z.input<typeof classUpdateSchema>;
type FormValues = z.output<typeof classUpdateSchema>;

function ClassForm({ cls, onDone }: { cls: ClassDto | null; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const { data: trainers } = useQuery({
    queryKey: ['trainers'],
    queryFn: () => api<TrainerOption[]>('/staff/trainers'),
  });
  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormInput, unknown, FormValues>({
    resolver: zodResolver(classUpdateSchema),
    defaultValues: {
      name: cls?.name ?? '',
      trainerId: cls?.trainerId ?? '',
      capacity: String(cls?.capacity ?? 20),
      daysOfWeek: cls?.daysOfWeek ?? [1, 2, 3, 4, 5, 6],
      startTime: cls?.startTime ?? '07:00',
      durationMin: String(cls?.durationMin ?? 60),
      description: cls?.description ?? '',
      isActive: cls?.isActive ?? true,
    },
  });

  const submit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await api<ClassDto>(
        cls ? `/classes/${cls.id}` : '/classes',
        apiJson(cls ? 'PATCH' : 'POST', values),
      );
      reset();
      onDone();
      await queryClient.invalidateQueries({ queryKey: ['classes'] });
      await queryClient.invalidateQueries({ queryKey: ['class-schedule'] });
    } catch (err) {
      setFormError(applyServerErrors(err, setError));
    }
  });

  return (
    <form
      onSubmit={submit}
      noValidate
      className="grid gap-3 border-t border-border pt-4 sm:grid-cols-3"
    >
      <h3 className="text-sm font-semibold sm:col-span-3">
        {cls ? `Edit ${cls.name}` : 'Add a class'}
      </h3>
      <Field id="c-name" label="Name *" error={errors.name?.message}>
        <Input id="c-name" aria-invalid={!!errors.name} {...register('name')} />
      </Field>
      {trainers && (
        <Field id="c-trainer" label="Trainer" error={errors.trainerId?.message}>
          <Select id="c-trainer" {...register('trainerId')}>
            <option value="">None</option>
            {cls?.trainerId && !trainers.some((t) => t.id === cls.trainerId) && (
              <option value={cls.trainerId}>{cls.trainerName ?? 'Former trainer'}</option>
            )}
            {trainers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <Field id="c-capacity" label="Places *" error={errors.capacity?.message}>
        <Input id="c-capacity" inputMode="numeric" {...register('capacity')} />
      </Field>
      <Field id="c-start" label="Starts at (24 h) *" error={errors.startTime?.message}>
        <Input id="c-start" type="time" {...register('startTime')} />
      </Field>
      <Field id="c-duration" label="Minutes *" error={errors.durationMin?.message}>
        <Input id="c-duration" inputMode="numeric" {...register('durationMin')} />
      </Field>
      <Field id="c-description" label="Description" error={errors.description?.message}>
        <Input id="c-description" {...register('description')} />
      </Field>
      <fieldset className="sm:col-span-3">
        <legend className="mb-1 text-sm font-medium">Days</legend>
        <Controller
          control={control}
          name="daysOfWeek"
          render={({ field }) => {
            const value = (field.value ?? []) as number[];
            return (
              <div className="flex flex-wrap gap-2">
                {WEEKDAY_LABELS.map((label, d) => (
                  <label
                    key={label}
                    className={cn(
                      'flex cursor-pointer items-center gap-1 rounded-full border border-border px-3 py-1 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary',
                      value.includes(d) && 'bg-primary text-primary-fg',
                    )}
                  >
                    <input
                      type="checkbox"
                      className="sr-only"
                      checked={value.includes(d)}
                      onChange={(e) =>
                        field.onChange(
                          e.target.checked ? [...value, d] : value.filter((x) => x !== d),
                        )
                      }
                    />
                    {label}
                  </label>
                ))}
              </div>
            );
          }}
        />
        {errors.daysOfWeek && (
          <p className="mt-1 text-sm text-danger">{errors.daysOfWeek.message}</p>
        )}
      </fieldset>
      {cls && (
        <label className="flex items-center gap-2 text-sm sm:col-span-3">
          <input type="checkbox" className="h-4 w-4" {...register('isActive')} />
          Running (untick to stop the class; past bookings are kept)
        </label>
      )}
      {formError && <p className="text-sm text-danger sm:col-span-3">{formError}</p>}
      <div className="flex justify-end gap-2 sm:col-span-3">
        {cls && (
          <Button type="button" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        )}
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Saving…' : cls ? 'Save' : 'Add class'}
        </Button>
      </div>
    </form>
  );
}
