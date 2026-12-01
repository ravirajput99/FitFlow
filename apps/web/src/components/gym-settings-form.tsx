'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm, type Path } from 'react-hook-form';
import type { z } from 'zod';
import {
  GST_STATES,
  gymSettingsUpdateSchema,
  type GymDto,
  type GymSettingsUpdateInput,
} from '@fitflow/shared';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Field,
  Input,
  Select,
} from '@fitflow/ui';
import { applyServerErrors } from '@/lib/form-errors';

type FormInput = GymSettingsUpdateInput;
export type GymSettingsValues = z.output<typeof gymSettingsUpdateSchema>;

function toDefaults(g: GymDto): FormInput {
  return {
    name: g.name,
    legalName: g.legalName ?? '',
    gstStateCode: g.gstStateCode ?? '',
    gstin: g.gstin ?? '',
    phone: g.phone ?? '',
    email: g.email ?? '',
    address: g.address ?? '',
    city: g.city ?? '',
    state: g.state ?? '',
    pincode: g.pincode ?? '',
    invoicePrefix: g.invoicePrefix,
    openingHours: g.openingHours ?? '',
  };
}

/** Gym profile used on invoices, receipts and the member app. */
export function GymSettingsForm({
  gym,
  onSubmit,
}: {
  gym: GymDto;
  onSubmit: (values: GymSettingsValues) => Promise<void>;
}) {
  const [formError, setFormError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormInput, unknown, GymSettingsValues>({
    resolver: zodResolver(gymSettingsUpdateSchema),
    defaultValues: toDefaults(gym),
  });

  const submit = handleSubmit(async (values) => {
    setFormError(null);
    setSaved(false);
    try {
      await onSubmit(values);
      setSaved(true);
    } catch (err) {
      setFormError(applyServerErrors(err, setError));
    }
  });

  const text = (
    name: Path<FormInput>,
    label: string,
    { hint, ...props }: Record<string, string> = {},
  ) => (
    <Field id={name} label={label} error={errors[name]?.message} hint={hint}>
      <Input id={name} aria-invalid={!!errors[name]} {...register(name)} {...props} />
    </Field>
  );

  return (
    <form onSubmit={submit} noValidate>
      <Card>
        <CardHeader>
          <CardTitle>Gym profile</CardTitle>
          <p className="text-sm text-fg-muted">Printed on invoices and shown in the member app.</p>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          {text('name', 'Gym name *')}
          {text('legalName', 'Legal / business name', { hint: 'As registered for GST' })}
          <Field
            id="gstStateCode"
            label="State (for GST)"
            error={errors.gstStateCode?.message}
            hint="Decides CGST + SGST or IGST on invoices"
          >
            <Select id="gstStateCode" {...register('gstStateCode')}>
              <option value="">Not set</option>
              {GST_STATES.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.code} · {s.name}
                </option>
              ))}
            </Select>
          </Field>
          {text('gstin', 'GSTIN', { autoCapitalize: 'characters', placeholder: '27ABCDE1234F1Z5' })}
          {text('phone', 'Phone', { type: 'tel', inputMode: 'tel' })}
          {text('email', 'Email', { type: 'email' })}
          <div className="sm:col-span-2">{text('address', 'Address')}</div>
          {text('city', 'City')}
          {text('state', 'State')}
          {text('pincode', 'PIN code', { inputMode: 'numeric' })}
          {text('invoicePrefix', 'Invoice number prefix *', {
            autoCapitalize: 'characters',
            hint: 'Up to 4 characters, e.g. INV → INV/26-27/0001',
          })}
          <div className="sm:col-span-2">
            {text('openingHours', 'Opening hours', { placeholder: 'Mon–Sat 6 am–10 pm' })}
          </div>

          {formError && (
            <p
              role="alert"
              className="rounded-md bg-danger/10 px-3 py-2 text-sm text-danger sm:col-span-2"
            >
              {formError}
            </p>
          )}
          <div className="flex items-center justify-end gap-3 sm:col-span-2">
            {saved && (
              <span role="status" className="text-sm text-success">
                Saved.
              </span>
            )}
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Saving…' : 'Save profile'}
            </Button>
          </div>
        </CardContent>
      </Card>
    </form>
  );
}
