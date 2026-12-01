'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import {
  PAYMENT_MODES,
  PAYMENT_MODE_LABELS,
  PERMISSIONS,
  formatINR,
  membershipChargeLines,
  membershipCreateSchema,
  rupeesSchema,
  taxLines,
  todayIn,
  type GymDto,
  type MembershipDto,
  type Paginated,
  type PlanDto,
  type PtSessionDto,
  type TrainerOption,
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
import { MembershipBadge } from '@/components/membership-badge';
import { api, apiJson } from '@/lib/api-client';
import { applyServerErrors } from '@/lib/form-errors';
import { formatDate } from '@/lib/format';
import { useCan } from '@/lib/use-me';

type Action = 'freeze' | 'unfreeze' | 'cancel' | 'sessions';

/** A member's membership history with sell/renew, freeze, unfreeze and cancel. */
/** `readOnly`: the member was removed, so show history without actions. */
export function MembershipsCard({
  memberId,
  readOnly = false,
}: {
  memberId: string;
  readOnly?: boolean;
}) {
  const can = useCan();
  const canWrite = can(PERMISSIONS.MEMBERSHIPS_WRITE) && !readOnly;
  const canLog = can(PERMISSIONS.TRAINING_WRITE) && !readOnly;
  const queryClient = useQueryClient();
  const queryKey = ['memberships', memberId];

  const { data, isPending, isError, error } = useQuery({
    queryKey,
    queryFn: () => api<Paginated<MembershipDto>>(`/memberships?memberId=${memberId}&pageSize=100`),
  });

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey }),
      queryClient.invalidateQueries({ queryKey: ['members'] }),
    ]);

  const act = useMutation({
    mutationFn: ({ id, action, body }: { id: string; action: Action; body?: object }) =>
      api<MembershipDto>(`/memberships/${id}/${action}`, apiJson('POST', body ?? {})),
    onSuccess: refresh,
  });

  const freeze = (m: MembershipDto) => {
    const today = todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone);
    const fromDate = window.prompt(
      `Freeze ${m.planName} from which date? (YYYY-MM-DD, today or earlier)`,
      today,
    );
    if (fromDate) act.mutate({ id: m.id, action: 'freeze', body: { fromDate } });
  };
  const cancel = (m: MembershipDto) => {
    const invoiceNote =
      m.invoice?.status === 'UNPAID'
        ? ` Its unpaid invoice ${m.invoice.number} is cancelled too.`
        : '';
    const reason = window.prompt(`Cancel ${m.planName}?${invoiceNote} Reason:`);
    if (reason?.trim()) act.mutate({ id: m.id, action: 'cancel', body: { reason } });
  };

  const items = data?.items ?? [];

  return (
    <Card>
      <CardHeader>
        <CardTitle>Memberships</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {isPending && <p className="text-sm text-fg-muted">Loading…</p>}
        {isError && <p className="text-sm text-danger">{error.message}</p>}
        {data && items.length === 0 && <p className="text-sm text-fg-muted">No memberships yet.</p>}
        {items.length > 0 && (
          <ul className="divide-y divide-border rounded-md border border-border">
            {items.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{m.planName}</span>
                    <MembershipBadge status={m.displayStatus} />
                  </div>
                  {m.planKind === 'PT' && (
                    <div className="text-sm">
                      Personal training{m.trainerName && ` with ${m.trainerName}`} ·{' '}
                      <strong>
                        {m.sessionsUsed} of {m.sessions}
                      </strong>{' '}
                      sessions used
                    </div>
                  )}
                  <div className="text-sm text-fg-muted">
                    {formatDate(m.startDate)} – {formatDate(m.endDate)}
                    {m.daysLeft !== null && ` · ${m.daysLeft} days left`}
                    {m.frozenFrom && ` · frozen since ${formatDate(m.frozenFrom)}`}
                    {m.frozenDays > 0 && ` · extended ${m.frozenDays} days for freezes`}
                  </div>
                  <div className="text-xs text-fg-muted">
                    {formatINR(m.pricePaise - m.discountPaise)}
                    {m.discountPaise > 0 && ` (after ${formatINR(m.discountPaise)} off)`}
                    {m.joiningFeePaise > 0 && ` + ${formatINR(m.joiningFeePaise)} joining`}
                    {m.cancelReason && ` · cancelled: ${m.cancelReason}`}
                    {m.notes && ` · ${m.notes}`}
                  </div>
                  {m.planKind === 'PT' && m.sessionsUsed > 0 && (
                    <PtSessions membershipId={m.id} onChange={refresh} />
                  )}
                  {m.invoice && (
                    <div className="text-xs">
                      <Link
                        href={`/billing/${m.invoice.id}`}
                        className="font-mono text-primary hover:underline"
                      >
                        {m.invoice.number}
                      </Link>
                      {m.invoice.status === 'CANCELLED'
                        ? ' · invoice cancelled'
                        : m.invoice.paidPaise < m.invoice.totalPaise
                          ? ` · ${formatINR(m.invoice.totalPaise - m.invoice.paidPaise)} due`
                          : ' · paid'}
                    </div>
                  )}
                </div>
                {(canWrite || canLog) && (
                  <div className="flex gap-2">
                    {canLog &&
                      m.planKind === 'PT' &&
                      m.displayStatus === 'ACTIVE' &&
                      m.sessionsUsed < (m.sessions ?? 0) && (
                        <Button
                          size="sm"
                          disabled={act.isPending}
                          onClick={() => act.mutate({ id: m.id, action: 'sessions' })}
                        >
                          Log a session today
                        </Button>
                      )}
                    {canWrite && m.displayStatus === 'ACTIVE' && (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={act.isPending}
                        onClick={() => freeze(m)}
                      >
                        Freeze
                      </Button>
                    )}
                    {canWrite && m.displayStatus === 'FROZEN' && (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={act.isPending}
                        onClick={() => act.mutate({ id: m.id, action: 'unfreeze' })}
                      >
                        Unfreeze
                      </Button>
                    )}
                    {canWrite && ['ACTIVE', 'UPCOMING', 'FROZEN'].includes(m.displayStatus) && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-danger"
                        disabled={act.isPending}
                        onClick={() => cancel(m)}
                      >
                        Cancel
                      </Button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {act.isError && (
          <p role="alert" className="text-sm text-danger">
            {act.error.message}
          </p>
        )}

        {canWrite && data && (
          <SellMembershipForm memberId={memberId} history={items} onSold={refresh} />
        )}
      </CardContent>
    </Card>
  );
}

/** Money collected at the counter: blank (or 0) means bill only, no payment yet. */
const collectSchema = z
  .object({
    amountPaise: z.union([z.literal(''), rupeesSchema]),
    mode: z.enum(PAYMENT_MODES),
  })
  .transform((p) =>
    p.amountPaise === '' || p.amountPaise === 0 ? undefined : { ...p, amountPaise: p.amountPaise },
  );

/** Rupees in the form, paise to the API. */
const sellFormSchema = membershipCreateSchema.extend({
  discountPaise: rupeesSchema,
  payment: collectSchema,
});
type SellInput = z.input<typeof sellFormSchema>;
type SellValues = z.output<typeof sellFormSchema>;

function SellMembershipForm({
  memberId,
  history,
  onSold,
}: {
  memberId: string;
  history: MembershipDto[];
  onSold: () => Promise<unknown>;
}) {
  const can = useCan();
  const canCollect = can(PERMISSIONS.BILLING_WRITE);
  const [formError, setFormError] = useState<string | null>(null);
  const { data: plans } = useQuery({
    queryKey: ['plans', { includeInactive: false }],
    queryFn: () => api<PlanDto[]>('/plans?includeInactive=false'),
  });
  const { data: gym } = useQuery({ queryKey: ['gym'], queryFn: () => api<GymDto>('/gym') });
  const { data: trainers } = useQuery({
    queryKey: ['trainers'],
    queryFn: () => api<TrainerOption[]>('/staff/trainers'),
  });

  const defaultValues: SellInput = {
    memberId,
    planId: '',
    startDate: '',
    discountPaise: '0',
    trainerId: '',
    notes: '',
    payment: { amountPaise: '', mode: 'UPI' },
  };
  const {
    register,
    handleSubmit,
    reset,
    setError,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<SellInput, unknown, SellValues>({
    resolver: zodResolver(sellFormSchema),
    defaultValues,
  });

  const plan = plans?.find((p) => p.id === watch('planId'));
  // Joining fee: on the first purchase of that kind (gym membership or PT), as the API does.
  const isFirst = !history.some((m) => m.planKind === (plan?.kind ?? 'MEMBERSHIP'));
  const discount = rupeesSchema.safeParse(watch('discountPaise') ?? '0');

  const submit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      // The trainer field is hidden for non-PT plans but keeps its value: don't send it.
      const body = plan?.kind === 'PT' ? values : { ...values, trainerId: undefined };
      await api<MembershipDto>('/memberships', apiJson('POST', body));
      reset(defaultValues);
      await onSold();
    } catch (err) {
      setFormError(applyServerErrors(err, setError));
    }
  });

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3 border-t border-border pt-5">
      <h3 className="text-sm font-semibold">{isFirst ? 'Sell a membership' : 'Renew / add'}</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="planId" label="Plan *" error={errors.planId?.message}>
          <Select id="planId" aria-invalid={!!errors.planId} {...register('planId')}>
            <option value="">Choose a plan…</option>
            {plans?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {p.kind === 'PT' ? `PT, ${p.sessions} sessions in ` : ''}
                {p.durationDays} days · {formatINR(p.pricePaise)}
              </option>
            ))}
          </Select>
        </Field>
        {plan?.kind === 'PT' && (
          <Field id="trainerId" label="Trainer *" error={errors.trainerId?.message}>
            <Select id="trainerId" aria-invalid={!!errors.trainerId} {...register('trainerId')}>
              <option value="">Choose a trainer…</option>
              {trainers?.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field
          id="startDate"
          label="Start date"
          hint={
            plan?.kind === 'PT'
              ? 'Blank: today'
              : 'Blank: day after the current membership ends, or today'
          }
          error={errors.startDate?.message}
        >
          <Input id="startDate" type="date" {...register('startDate')} />
        </Field>
        <Field id="discountPaise" label="Discount (₹)" error={errors.discountPaise?.message}>
          <Input id="discountPaise" inputMode="decimal" {...register('discountPaise')} />
        </Field>
        <Field id="notes" label="Notes" error={errors.notes?.message}>
          <Input id="notes" {...register('notes')} />
        </Field>
        {canCollect && (
          <>
            <Field
              id="payment.amountPaise"
              label="Collect now (₹)"
              hint="Blank = bill only; record payment later"
              error={errors.payment?.amountPaise?.message}
            >
              <Input
                id="payment.amountPaise"
                inputMode="decimal"
                {...register('payment.amountPaise')}
              />
            </Field>
            <Field id="payment.mode" label="Paid by" error={errors.payment?.mode?.message}>
              <Select id="payment.mode" {...register('payment.mode')}>
                {PAYMENT_MODES.map((m) => (
                  <option key={m} value={m}>
                    {PAYMENT_MODE_LABELS[m]}
                  </option>
                ))}
              </Select>
            </Field>
          </>
        )}
      </div>

      {plan && discount.success && gym && (
        <PriceSummary
          plan={plan}
          discountPaise={discount.data}
          isFirst={isFirst}
          gstRegistered={!!gym.gstin}
        />
      )}
      {formError && <p className="text-sm text-danger">{formError}</p>}
      <div className="flex justify-end">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Saving…' : isFirst ? 'Sell membership' : 'Add membership'}
        </Button>
      </div>
    </form>
  );
}

/** The invoice total, computed exactly as the API will (same shared GST maths). */
function PriceSummary({
  plan,
  discountPaise,
  isFirst,
  gstRegistered,
}: {
  plan: PlanDto;
  discountPaise: number;
  isFirst: boolean;
  gstRegistered: boolean;
}) {
  if (discountPaise > plan.pricePaise) return null;
  const t = taxLines(
    membershipChargeLines(plan, discountPaise, isFirst),
    gstRegistered ? 'intra' : 'none',
  );
  const gst = t.cgstPaise + t.sgstPaise + t.igstPaise;
  return (
    <p className="rounded-md bg-muted px-3 py-2 text-sm">
      {formatINR(plan.pricePaise)}
      {discountPaise > 0 && ` − ${formatINR(discountPaise)} discount`}
      {isFirst && plan.joiningFeePaise > 0 && ` + ${formatINR(plan.joiningFeePaise)} joining fee`}
      {gstRegistered
        ? ` + ${formatINR(gst)} GST (${plan.taxRateBps / 100}%) = `
        : ' (no GST: bill of supply) = '}
      <strong>{formatINR(t.totalPaise)}</strong>
    </p>
  );
}

/** A PT package's logged sessions, loaded when opened; each can be undone. */
function PtSessions({
  membershipId,
  onChange,
}: {
  membershipId: string;
  onChange: () => Promise<unknown>;
}) {
  const can = useCan();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const key = ['pt-sessions', membershipId];
  const { data } = useQuery({
    queryKey: key,
    queryFn: () => api<PtSessionDto[]>(`/memberships/${membershipId}/sessions`),
    enabled: open,
  });
  const undo = useMutation({
    mutationFn: (id: string) =>
      api<MembershipDto>(`/memberships/sessions/${id}`, { method: 'DELETE' }),
    onSuccess: () => Promise.all([onChange(), queryClient.invalidateQueries({ queryKey: key })]),
  });
  return (
    <details className="text-sm" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer text-fg-muted">Sessions</summary>
      <ul className="mt-1 flex flex-col gap-1">
        {data?.map((s) => (
          <li key={s.id} className="flex items-center gap-2">
            {formatDate(s.date)}
            {s.notes && <span className="text-fg-muted">· {s.notes}</span>}
            {s.loggedByName && <span className="text-fg-muted">· by {s.loggedByName}</span>}
            {can(PERMISSIONS.TRAINING_WRITE) && (
              <Button
                size="sm"
                variant="ghost"
                disabled={undo.isPending}
                onClick={() => {
                  if (window.confirm('Undo this session?')) undo.mutate(s.id);
                }}
              >
                Undo
              </Button>
            )}
          </li>
        ))}
      </ul>
      {undo.isError && <p className="text-danger">{undo.error.message}</p>}
    </details>
  );
}
