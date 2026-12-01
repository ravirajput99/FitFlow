'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { PERMISSIONS, STAFF_ROLE_KEYS, staffCreateSchema, type StaffDto } from '@fitflow/shared';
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
import { formatDate, formatPhone } from '@/lib/format';
import { applyServerErrors } from '@/lib/form-errors';
import { useCan, useMe } from '@/lib/use-me';

const ROLE_LABELS = { MANAGER: 'Manager', RECEPTIONIST: 'Receptionist', TRAINER: 'Trainer' };

export default function StaffPage() {
  const can = useCan();
  const { data: me } = useMe();
  const queryClient = useQueryClient();
  const { data, isPending, isError, error } = useQuery({
    queryKey: ['staff'],
    queryFn: () => api<StaffDto[]>('/staff'),
  });

  const change = useMutation({
    mutationFn: ({ id, body }: { id: string; body: object }) =>
      api<StaffDto>(`/staff/${id}`, apiJson('PATCH', body)),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['staff'] }),
  });

  /** Mirrors the API: never the owner or yourself; managers only by the owner. */
  const canChange = (s: StaffDto) =>
    can(PERMISSIONS.STAFF_WRITE) &&
    s.id !== me?.id &&
    s.roleKey !== 'OWNER' &&
    (s.roleKey !== 'MANAGER' || can(PERMISSIONS.ROLES_MANAGE));

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-semibold">Staff</h1>
        <p className="text-sm text-fg-muted">
          Logins for your team. Trainers sign in to the FitFlow app with their mobile number;
          everyone else signs in here with email and password.
        </p>
      </div>

      {can(PERMISSIONS.STAFF_WRITE) && <AddStaff />}

      {change.isError && <p className="text-sm text-danger">{change.error.message}</p>}
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="border-b border-border text-xs uppercase tracking-wide text-fg-muted">
            <tr>
              <th className="px-4 py-3 font-medium">Name</th>
              <th className="px-4 py-3 font-medium">Role</th>
              <th className="px-4 py-3 font-medium">Login</th>
              <th className="px-4 py-3 font-medium">Last login</th>
              <th className="px-4 py-3 font-medium">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {(isPending || isError) && (
              <tr>
                <td
                  colSpan={5}
                  className={cn('px-4 py-8 text-center', isError ? 'text-danger' : 'text-fg-muted')}
                >
                  {isPending ? 'Loading…' : error?.message}
                </td>
              </tr>
            )}
            {data?.map((s) => (
              <tr key={s.id} className="border-b border-border last:border-0">
                <td className="px-4 py-3 font-medium">
                  {s.name} {!s.isActive && <Badge tone="neutral">Switched off</Badge>}
                </td>
                <td className="px-4 py-3">{s.roleName}</td>
                <td className="px-4 py-3">
                  {s.email && <div>{s.email}</div>}
                  {s.phone && <div className="text-fg-muted">{formatPhone(s.phone)}</div>}
                </td>
                <td className="px-4 py-3 whitespace-nowrap">{formatDate(s.lastLoginAt)}</td>
                <td className="px-4 py-3 text-right whitespace-nowrap">
                  {canChange(s) && (
                    <div className="flex justify-end gap-2">
                      {s.email && (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={change.isPending}
                          onClick={() => {
                            const password = window.prompt(
                              `New password for ${s.name} (at least 8 characters). They will be signed out.`,
                            );
                            if (password) change.mutate({ id: s.id, body: { password } });
                          }}
                        >
                          Reset password
                        </Button>
                      )}
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={change.isPending}
                        onClick={() => change.mutate({ id: s.id, body: { isActive: !s.isActive } })}
                      >
                        {s.isActive ? 'Switch off' : 'Switch on'}
                      </Button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

type FormInput = z.input<typeof staffCreateSchema>;
type FormValues = z.output<typeof staffCreateSchema>;

function AddStaff() {
  const can = useCan();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    watch,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormInput, unknown, FormValues>({
    resolver: zodResolver(staffCreateSchema),
    defaultValues: { name: '', roleKey: 'TRAINER', phone: '', email: '', password: '' },
  });
  const trainer = watch('roleKey') === 'TRAINER';

  const submit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await api<StaffDto>('/staff', apiJson('POST', values));
      reset();
      await queryClient.invalidateQueries({ queryKey: ['staff'] });
      await queryClient.invalidateQueries({ queryKey: ['trainers'] });
    } catch (err) {
      setFormError(applyServerErrors(err, setError));
    }
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Add a staff login</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} noValidate className="grid gap-3 sm:grid-cols-2">
          <Field id="name" label="Name *" error={errors.name?.message}>
            <Input id="name" aria-invalid={!!errors.name} {...register('name')} />
          </Field>
          <Field id="roleKey" label="Role" error={errors.roleKey?.message}>
            <Select id="roleKey" {...register('roleKey')}>
              {STAFF_ROLE_KEYS.filter((k) => k !== 'MANAGER' || can(PERMISSIONS.ROLES_MANAGE)).map(
                (k) => (
                  <option key={k} value={k}>
                    {ROLE_LABELS[k]}
                  </option>
                ),
              )}
            </Select>
          </Field>
          <Field
            id="phone"
            label={trainer ? 'Mobile * (for app login)' : 'Mobile'}
            error={errors.phone?.message}
          >
            <Input id="phone" type="tel" inputMode="tel" {...register('phone')} />
          </Field>
          <Field
            id="email"
            label={trainer ? 'Email (optional, for the web panel)' : 'Email *'}
            error={errors.email?.message}
          >
            <Input id="email" type="email" autoComplete="off" {...register('email')} />
          </Field>
          <Field
            id="password"
            label="Password"
            hint="At least 8 characters. Share it with them in person."
            error={errors.password?.message}
          >
            <Input
              id="password"
              type="password"
              autoComplete="new-password"
              {...register('password')}
            />
          </Field>
          {formError && <p className="text-sm text-danger sm:col-span-2">{formError}</p>}
          <div className="flex justify-end sm:col-span-2">
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Adding…' : 'Add login'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
