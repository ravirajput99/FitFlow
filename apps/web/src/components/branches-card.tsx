'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { branchCreateSchema, type BranchDto } from '@fitflow/shared';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Field, Input } from '@fitflow/ui';
import { api, apiJson } from '@/lib/api-client';
import { applyServerErrors } from '@/lib/form-errors';

type FormInput = z.input<typeof branchCreateSchema>;
type FormValues = z.output<typeof branchCreateSchema>;

/** Branches of a multi-location gym. Deactivate instead of deleting: members point at them. */
export function BranchesCard() {
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const { data: branches, isPending } = useQuery({
    queryKey: ['branches'],
    queryFn: () => api<BranchDto[]>('/branches'),
  });

  const toggle = useMutation({
    mutationFn: (b: BranchDto) =>
      api<BranchDto>(`/branches/${b.id}`, apiJson('PATCH', { isActive: !b.isActive })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['branches'] }),
  });

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormInput, unknown, FormValues>({
    resolver: zodResolver(branchCreateSchema),
    defaultValues: { name: '', city: '', phone: '', address: '' },
  });

  const add = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await api<BranchDto>('/branches', apiJson('POST', values));
      reset();
      await queryClient.invalidateQueries({ queryKey: ['branches'] });
    } catch (err) {
      setFormError(applyServerErrors(err, setError));
    }
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Branches</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {isPending ? (
          <p className="text-sm text-fg-muted">Loading…</p>
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border">
            {branches?.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{b.name}</div>
                  <div className="text-xs text-fg-muted">
                    {[b.city, b.phone, b.address].filter(Boolean).join(' · ') || 'No details'}
                  </div>
                </div>
                {!b.isActive && <Badge>Inactive</Badge>}
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={toggle.isPending}
                  onClick={() => toggle.mutate(b)}
                >
                  {b.isActive ? 'Deactivate' : 'Reactivate'}
                </Button>
              </li>
            ))}
          </ul>
        )}
        {toggle.isError && <p className="text-sm text-danger">{toggle.error.message}</p>}

        <form onSubmit={add} noValidate className="grid gap-3 sm:grid-cols-2">
          <Field id="branch-name" label="New branch name *" error={errors.name?.message}>
            <Input id="branch-name" aria-invalid={!!errors.name} {...register('name')} />
          </Field>
          <Field id="branch-city" label="City" error={errors.city?.message}>
            <Input id="branch-city" {...register('city')} />
          </Field>
          <Field id="branch-phone" label="Phone" error={errors.phone?.message}>
            <Input id="branch-phone" type="tel" {...register('phone')} />
          </Field>
          <Field id="branch-address" label="Address" error={errors.address?.message}>
            <Input id="branch-address" {...register('address')} />
          </Field>
          {formError && <p className="text-sm text-danger sm:col-span-2">{formError}</p>}
          <div className="flex justify-end sm:col-span-2">
            <Button type="submit" variant="secondary" disabled={isSubmitting}>
              {isSubmitting ? 'Adding…' : 'Add branch'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
