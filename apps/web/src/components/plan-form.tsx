'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import {
  GST_RATES_BPS,
  GYM_SAC_CODE,
  PLAN_KINDS,
  paiseToRupees,
  planUpdateSchema,
  rupeesSchema,
  type PlanDto,
} from '@fitflow/shared';
import { Button, Card, CardContent, Field, Input, Select, Textarea } from '@fitflow/ui';
import { applyServerErrors } from '@/lib/form-errors';

/**
 * Same rules as the API, but money is typed in rupees and converted to paise.
 * Uses the PATCH schema for create and edit (blank description = clear it on edit).
 */
const planFormSchema = planUpdateSchema.extend({
  pricePaise: rupeesSchema,
  joiningFeePaise: rupeesSchema,
  /** Create only. On edit the select is disabled (so not sent): a plan's kind never changes. */
  kind: z.enum(PLAN_KINDS).optional(),
});
type FormInput = z.input<typeof planFormSchema>;
export type PlanFormValues = z.output<typeof planFormSchema>;

function toDefaults(plan?: PlanDto): FormInput {
  return {
    name: plan?.name ?? '',
    description: plan?.description ?? '',
    durationDays: String(plan?.durationDays ?? 30),
    pricePaise: plan ? paiseToRupees(plan.pricePaise) : '',
    joiningFeePaise: plan ? paiseToRupees(plan.joiningFeePaise) : '0',
    taxRateBps: String(plan?.taxRateBps ?? 1800),
    sacCode: plan?.sacCode ?? GYM_SAC_CODE,
    isActive: plan?.isActive ?? true,
    kind: plan?.kind ?? 'MEMBERSHIP',
    sessions: plan?.sessions ? String(plan.sessions) : '',
  };
}

export function PlanForm({
  plan,
  submitLabel,
  onSubmit,
}: {
  plan?: PlanDto;
  submitLabel: string;
  onSubmit: (values: PlanFormValues) => Promise<void>;
}) {
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<FormInput, unknown, PlanFormValues>({
    resolver: zodResolver(planFormSchema),
    defaultValues: toDefaults(plan),
  });

  const submit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await onSubmit(values);
    } catch (err) {
      setFormError(applyServerErrors(err, setError));
    }
  });

  return (
    <form onSubmit={submit} noValidate>
      <Card>
        <CardContent className="grid gap-4 pt-5 sm:grid-cols-2">
          <Field id="name" label="Plan name *" error={errors.name?.message}>
            <Input id="name" aria-invalid={!!errors.name} {...register('name')} />
          </Field>
          <Field
            id="kind"
            label="Type"
            hint={plan ? 'Fixed once the plan exists' : undefined}
            error={errors.kind?.message}
          >
            <Select id="kind" disabled={!!plan} {...register('kind')}>
              <option value="MEMBERSHIP">Gym membership</option>
              <option value="PT">Personal-training package</option>
            </Select>
          </Field>
          {watch('kind') === 'PT' && (
            <Field
              id="sessions"
              label="Sessions in the package *"
              hint="Use them within the duration below"
              error={errors.sessions?.message}
            >
              <Input
                id="sessions"
                type="number"
                inputMode="numeric"
                min={1}
                aria-invalid={!!errors.sessions}
                {...register('sessions')}
              />
            </Field>
          )}
          <Field
            id="durationDays"
            label="Duration (days) *"
            hint="30 = monthly, 90 = quarterly, 365 = annual"
            error={errors.durationDays?.message}
          >
            <Input
              id="durationDays"
              type="number"
              inputMode="numeric"
              min={1}
              aria-invalid={!!errors.durationDays}
              {...register('durationDays')}
            />
          </Field>
          <Field id="pricePaise" label="Price (₹, before GST) *" error={errors.pricePaise?.message}>
            <Input
              id="pricePaise"
              inputMode="decimal"
              placeholder="1500"
              aria-invalid={!!errors.pricePaise}
              {...register('pricePaise')}
            />
          </Field>
          <Field
            id="joiningFeePaise"
            label="Joining fee (₹)"
            hint="Charged on a member's first membership only"
            error={errors.joiningFeePaise?.message}
          >
            <Input
              id="joiningFeePaise"
              inputMode="decimal"
              aria-invalid={!!errors.joiningFeePaise}
              {...register('joiningFeePaise')}
            />
          </Field>
          <Field id="taxRateBps" label="GST rate" error={errors.taxRateBps?.message}>
            <Select id="taxRateBps" {...register('taxRateBps')}>
              {GST_RATES_BPS.map((bps) => (
                <option key={bps} value={bps}>
                  {bps / 100}%
                </option>
              ))}
            </Select>
          </Field>
          <Field
            id="sacCode"
            label="SAC code"
            hint="999723 for gym and fitness services"
            error={errors.sacCode?.message}
          >
            <Input id="sacCode" inputMode="numeric" {...register('sacCode')} />
          </Field>
          <Field
            id="description"
            label="Description"
            error={errors.description?.message}
            className="sm:col-span-2"
          >
            <Textarea id="description" {...register('description')} />
          </Field>
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input type="checkbox" className="h-4 w-4" {...register('isActive')} />
            On sale (untick to stop selling this plan; existing memberships are kept)
          </label>

          {formError && (
            <p
              role="alert"
              className="rounded-md bg-danger/10 px-3 py-2 text-sm text-danger sm:col-span-2"
            >
              {formError}
            </p>
          )}
          <div className="flex justify-end sm:col-span-2">
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Saving…' : submitLabel}
            </Button>
          </div>
        </CardContent>
      </Card>
    </form>
  );
}
