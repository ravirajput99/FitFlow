'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import {
  useFieldArray,
  useForm,
  type Control,
  type FieldErrors,
  type UseFormRegister,
  type UseFormRegisterReturn,
} from 'react-hook-form';
import type { z } from 'zod';
import {
  MUSCLE_GROUP_LABELS,
  programUpdateSchema,
  type ExerciseDto,
  type Paginated,
  type ProgramDto,
} from '@fitflow/shared';
import { Button, Card, CardContent, Field, Input, Select, Textarea } from '@fitflow/ui';
import { api } from '@/lib/api-client';
import { applyServerErrors } from '@/lib/form-errors';

const [workoutSchema, dietSchema] = programUpdateSchema.options;
type WorkoutInput = z.input<typeof workoutSchema>;
type DietInput = z.input<typeof dietSchema>;
export type ProgramFormValues = z.output<typeof programUpdateSchema>;

type Source = Pick<ProgramDto, 'name' | 'notes'> & { content: unknown };

/** Workout or diet editor. `from` pre-fills it (a template, or the plan being edited). */
export function ProgramForm(props: {
  kind: 'WORKOUT' | 'DIET';
  from?: Source | null;
  submitLabel: string;
  onSubmit: (values: ProgramFormValues) => Promise<void>;
}) {
  return props.kind === 'WORKOUT' ? <WorkoutForm {...props} /> : <DietForm {...props} />;
}

type FormProps = Parameters<typeof ProgramForm>[0];

function NameAndNotes(props: {
  name: UseFormRegisterReturn;
  notes: UseFormRegisterReturn;
  errors: { name?: { message?: string }; notes?: { message?: string } };
}) {
  return (
    <Card>
      <CardContent className="grid gap-3 pt-5 sm:grid-cols-2">
        <Field id="name" label="Plan name *" error={props.errors.name?.message}>
          <Input id="name" aria-invalid={!!props.errors.name} {...props.name} />
        </Field>
        <Field id="notes" label="Notes for the member" error={props.errors.notes?.message}>
          <Input id="notes" {...props.notes} />
        </Field>
      </CardContent>
    </Card>
  );
}

// ------------------------------------------------------------------- workout

const blankExercise = { exerciseId: '', sets: 3, reps: '10', restSec: '', notes: '' };

function WorkoutForm({ from, submitLabel, onSubmit }: FormProps) {
  const content = from?.content as WorkoutInput['content'] | undefined;
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<WorkoutInput, unknown, ProgramFormValues>({
    resolver: zodResolver(workoutSchema),
    defaultValues: {
      kind: 'WORKOUT',
      name: from?.name ?? '',
      notes: from?.notes ?? '',
      content: content ?? { days: [{ name: 'Day 1', exercises: [blankExercise] }] },
    },
  });
  const days = useFieldArray({ control, name: 'content.days' });
  const [formError, setFormError] = useState<string | null>(null);
  const submit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await onSubmit(values);
    } catch (err) {
      setFormError(applyServerErrors(err, setError));
    }
  });

  // shortcut: the picker lists the first 100 active exercises; add search if libraries grow.
  const { data: library } = useQuery({
    queryKey: ['exercises', 'picker'],
    queryFn: () => api<Paginated<ExerciseDto>>('/exercises?pageSize=100'),
  });
  // Exercises retired since the plan was written still show by their saved name.
  const saved = (content?.days ?? []).flatMap((d) =>
    d.exercises.map((e) => ({ id: e.exerciseId, name: (e as { name?: string }).name ?? '' })),
  );
  const options = [
    ...(library?.items ?? []).map((e) => ({
      id: e.id,
      name: `${e.name} (${MUSCLE_GROUP_LABELS[e.muscleGroup]})`,
    })),
    ...saved.filter((s) => !library?.items.some((e) => e.id === s.id)),
  ].filter((o, i, all) => all.findIndex((x) => x.id === o.id) === i);

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <NameAndNotes name={register('name')} notes={register('notes')} errors={errors} />
      {days.fields.map((day, d) => (
        <Card key={day.id}>
          <CardContent className="flex flex-col gap-3 pt-5">
            <div className="flex items-end gap-2">
              <Field
                id={`day-${d}`}
                label={`Day ${d + 1}`}
                error={errors.content?.days?.[d]?.name?.message}
                className="flex-1"
              >
                <Input id={`day-${d}`} {...register(`content.days.${d}.name`)} />
              </Field>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Remove day ${d + 1}`}
                disabled={days.fields.length === 1}
                onClick={() => days.remove(d)}
              >
                <Trash2 size={16} />
              </Button>
            </div>
            <DayExercises
              control={control}
              register={register}
              errors={errors}
              day={d}
              options={options}
            />
          </CardContent>
        </Card>
      ))}
      {errors.content?.days?.message && (
        <p className="text-sm text-danger">{errors.content.days.message}</p>
      )}
      <div className="flex flex-wrap justify-between gap-2">
        <Button
          type="button"
          variant="secondary"
          disabled={days.fields.length >= 7}
          onClick={() =>
            days.append({ name: `Day ${days.fields.length + 1}`, exercises: [blankExercise] })
          }
        >
          <Plus size={16} aria-hidden /> Add day
        </Button>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Saving…' : submitLabel}
        </Button>
      </div>
      {formError && <p className="text-sm text-danger">{formError}</p>}
    </form>
  );
}

function DayExercises({
  control,
  register,
  errors,
  day,
  options,
}: {
  control: Control<WorkoutInput, unknown, ProgramFormValues>;
  register: UseFormRegister<WorkoutInput>;
  errors: FieldErrors<WorkoutInput>;
  day: number;
  options: { id: string; name: string }[];
}) {
  const items = useFieldArray({ control, name: `content.days.${day}.exercises` });
  const err = errors.content?.days?.[day]?.exercises;
  return (
    <div className="flex flex-col gap-2">
      {items.fields.map((item, i) => {
        const id = `d${day}e${i}`;
        const e = err?.[i];
        return (
          <div key={item.id} className="grid grid-cols-6 items-end gap-2 sm:grid-cols-12">
            <Field
              id={`${id}-ex`}
              label="Exercise"
              error={e?.exerciseId?.message}
              className="col-span-6 sm:col-span-4"
            >
              <Select
                id={`${id}-ex`}
                {...register(`content.days.${day}.exercises.${i}.exerciseId`)}
              >
                <option value="">Pick…</option>
                {options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              id={`${id}-sets`}
              label="Sets"
              error={e?.sets?.message}
              className="col-span-2 sm:col-span-1"
            >
              <Input
                id={`${id}-sets`}
                inputMode="numeric"
                {...register(`content.days.${day}.exercises.${i}.sets`)}
              />
            </Field>
            <Field
              id={`${id}-reps`}
              label="Reps"
              error={e?.reps?.message}
              className="col-span-2 sm:col-span-2"
            >
              <Input id={`${id}-reps`} {...register(`content.days.${day}.exercises.${i}.reps`)} />
            </Field>
            <Field
              id={`${id}-rest`}
              label="Rest (s)"
              error={e?.restSec?.message}
              className="col-span-2 sm:col-span-1"
            >
              <Input
                id={`${id}-rest`}
                inputMode="numeric"
                {...register(`content.days.${day}.exercises.${i}.restSec`)}
              />
            </Field>
            <Field
              id={`${id}-notes`}
              label="Notes"
              error={e?.notes?.message}
              className="col-span-5 sm:col-span-3"
            >
              <Input id={`${id}-notes`} {...register(`content.days.${day}.exercises.${i}.notes`)} />
            </Field>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Remove exercise"
              disabled={items.fields.length === 1}
              onClick={() => items.remove(i)}
            >
              <Trash2 size={16} />
            </Button>
          </div>
        );
      })}
      {err?.message && <p className="text-sm text-danger">{err.message}</p>}
      <div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={items.fields.length >= 30}
          onClick={() => items.append(blankExercise)}
        >
          <Plus size={14} aria-hidden /> Add exercise
        </Button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------- diet

const blankMeal = { name: '', time: '', items: '' };

function DietForm({ from, submitLabel, onSubmit }: FormProps) {
  const content = from?.content as DietInput['content'] | undefined;
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<DietInput, unknown, ProgramFormValues>({
    resolver: zodResolver(dietSchema),
    defaultValues: {
      kind: 'DIET',
      name: from?.name ?? '',
      notes: from?.notes ?? '',
      content: content ?? {
        meals: [
          { name: 'Breakfast', time: '8:00 am', items: '' },
          { name: 'Lunch', time: '1:00 pm', items: '' },
          { name: 'Dinner', time: '8:00 pm', items: '' },
        ],
      },
    },
  });
  const meals = useFieldArray({ control, name: 'content.meals' });
  const [formError, setFormError] = useState<string | null>(null);
  const submit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await onSubmit(values);
    } catch (err) {
      setFormError(applyServerErrors(err, setError));
    }
  });

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <NameAndNotes name={register('name')} notes={register('notes')} errors={errors} />
      <Card>
        <CardContent className="flex flex-col gap-4 pt-5">
          {meals.fields.map((meal, i) => {
            const e = errors.content?.meals?.[i];
            return (
              <div key={meal.id} className="grid grid-cols-6 items-start gap-2 sm:grid-cols-12">
                <Field
                  id={`m${i}-name`}
                  label="Meal"
                  error={e?.name?.message}
                  className="col-span-3 sm:col-span-3"
                >
                  <Input id={`m${i}-name`} {...register(`content.meals.${i}.name`)} />
                </Field>
                <Field
                  id={`m${i}-time`}
                  label="Time"
                  error={e?.time?.message}
                  className="col-span-3 sm:col-span-2"
                >
                  <Input id={`m${i}-time`} {...register(`content.meals.${i}.time`)} />
                </Field>
                <Field
                  id={`m${i}-items`}
                  label="What to eat"
                  error={e?.items?.message}
                  className="col-span-5 sm:col-span-6"
                >
                  <Textarea id={`m${i}-items`} rows={2} {...register(`content.meals.${i}.items`)} />
                </Field>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="mt-6"
                  aria-label={`Remove meal ${i + 1}`}
                  disabled={meals.fields.length === 1}
                  onClick={() => meals.remove(i)}
                >
                  <Trash2 size={16} />
                </Button>
              </div>
            );
          })}
        </CardContent>
      </Card>
      <div className="flex flex-wrap justify-between gap-2">
        <Button
          type="button"
          variant="secondary"
          disabled={meals.fields.length >= 12}
          onClick={() => meals.append(blankMeal)}
        >
          <Plus size={16} aria-hidden /> Add meal
        </Button>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Saving…' : submitLabel}
        </Button>
      </div>
      {formError && <p className="text-sm text-danger">{formError}</p>}
    </form>
  );
}
