'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import {
  LEAD_SOURCES,
  LEAD_SOURCE_LABELS,
  EDITABLE_LEAD_STATUSES,
  LEAD_STATUS_LABELS,
  leadUpdateSchema,
  type LeadDto,
} from '@fitflow/shared';
import { Button, Field, Input, Select, Textarea } from '@fitflow/ui';
import { applyServerErrors } from '@/lib/form-errors';

/** PATCH rules for both create and edit, like the member form: blank = clear on edit. */
type FormInput = z.input<typeof leadUpdateSchema>;
export type LeadFormValues = z.output<typeof leadUpdateSchema>;

const localPhone = (e164?: string) => e164?.replace(/^\+91/, '') ?? '';

export function LeadForm({
  lead,
  submitLabel,
  onSubmit,
}: {
  lead?: LeadDto;
  submitLabel: string;
  onSubmit: (values: LeadFormValues) => Promise<void>;
}) {
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormInput, unknown, LeadFormValues>({
    resolver: zodResolver(leadUpdateSchema),
    defaultValues: {
      name: lead?.name ?? '',
      phone: localPhone(lead?.phone),
      email: lead?.email ?? '',
      source: lead?.source ?? 'WALK_IN',
      interest: lead?.interest ?? '',
      notes: lead?.notes ?? '',
      followUpOn: lead?.followUpOn ?? '',
      // Joined (WON) enquiries are locked; WON itself is only set by converting.
      ...(lead &&
        !lead.memberId && { status: lead.status as (typeof EDITABLE_LEAD_STATUSES)[number] }),
    },
  });

  const submit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await onSubmit(values);
      if (!lead) reset();
    } catch (err) {
      setFormError(applyServerErrors(err, setError));
    }
  });

  return (
    <form onSubmit={submit} noValidate className="grid gap-3 sm:grid-cols-2">
      <Field id="name" label="Name *" error={errors.name?.message}>
        <Input id="name" aria-invalid={!!errors.name} {...register('name')} />
      </Field>
      <Field id="phone" label="Mobile *" error={errors.phone?.message}>
        <Input
          id="phone"
          type="tel"
          inputMode="tel"
          aria-invalid={!!errors.phone}
          {...register('phone')}
        />
      </Field>
      <Field id="source" label="Source" error={errors.source?.message}>
        <Select id="source" {...register('source')}>
          {LEAD_SOURCES.map((s) => (
            <option key={s} value={s}>
              {LEAD_SOURCE_LABELS[s]}
            </option>
          ))}
        </Select>
      </Field>
      <Field id="followUpOn" label="Next follow-up" error={errors.followUpOn?.message}>
        <Input id="followUpOn" type="date" {...register('followUpOn')} />
      </Field>
      <Field
        id="interest"
        label="Interested in"
        hint="Plan, goal, timing…"
        error={errors.interest?.message}
      >
        <Input id="interest" {...register('interest')} />
      </Field>
      <Field id="email" label="Email" error={errors.email?.message}>
        <Input id="email" type="email" {...register('email')} />
      </Field>
      {lead && !lead.memberId && (
        <Field id="status" label="Status" error={errors.status?.message}>
          <Select id="status" {...register('status')}>
            {EDITABLE_LEAD_STATUSES.map((s) => (
              <option key={s} value={s}>
                {LEAD_STATUS_LABELS[s]}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <Field id="notes" label="Notes" error={errors.notes?.message} className="sm:col-span-2">
        <Textarea id="notes" {...register('notes')} />
      </Field>
      {formError && <p className="text-sm text-danger sm:col-span-2">{formError}</p>}
      <div className="flex justify-end sm:col-span-2">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Saving…' : submitLabel}
        </Button>
      </div>
    </form>
  );
}
