'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import {
  PERMISSIONS,
  formatINR,
  membershipCreateSchema,
  rupeesSchema,
  taxPaise,
  todayIn,
  type MembershipDto,
  type Paginated,
  type PlanDto,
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

type Action = 'freeze' | 'unfreeze' | 'cancel';

/** A member's membership history with sell/renew, freeze, unfreeze and cancel. */
export function MembershipsCard({ memberId }: { memberId: string }) {
  const can = useCan();
  const canWrite = can(PERMISSIONS.MEMBERSHIPS_WRITE);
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
    const reason = window.prompt(`Cancel ${m.planName}? Reason:`);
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
                  </div>
                </div>
                {canWrite && (
                  <div className="flex gap-2">
                    {m.displayStatus === 'ACTIVE' && (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={act.isPending}
                        onClick={() => freeze(m)}
                      >
                        Freeze
                      </Button>
                    )}
                    {m.displayStatus === 'FROZEN' && (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={act.isPending}
                        onClick={() => act.mutate({ id: m.id, action: 'unfreeze' })}
                      >
                        Unfreeze
                      </Button>
                    )}
                    {['ACTIVE', 'UPCOMING', 'FROZEN'].includes(m.displayStatus) && (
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
          <SellMembershipForm memberId={memberId} isFirst={data.total === 0} onSold={refresh} />
        )}
      </CardContent>
    </Card>
  );
}

/** Rupees in the form, paise to the API. */
const sellFormSchema = membershipCreateSchema.extend({ discountPaise: rupeesSchema });
type SellInput = z.input<typeof sellFormSchema>;
type SellValues = z.output<typeof sellFormSchema>;

function SellMembershipForm({
  memberId,
  isFirst,
  onSold,
}: {
  memberId: string;
  isFirst: boolean;
  onSold: () => Promise<unknown>;
}) {
  const [formError, setFormError] = useState<string | null>(null);
  const { data: plans } = useQuery({
    queryKey: ['plans', { includeInactive: false }],
    queryFn: () => api<PlanDto[]>('/plans?includeInactive=false'),
  });

  const {
    register,
    handleSubmit,
    reset,
    setError,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<SellInput, unknown, SellValues>({
    resolver: zodResolver(sellFormSchema),
    defaultValues: { memberId, planId: '', startDate: '', discountPaise: '0', notes: '' },
  });

  const plan = plans?.find((p) => p.id === watch('planId'));
  const discount = rupeesSchema.safeParse(watch('discountPaise') ?? '0');

  const submit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await api<MembershipDto>('/memberships', apiJson('POST', values));
      reset();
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
                {p.name} · {p.durationDays} days · {formatINR(p.pricePaise)}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          id="startDate"
          label="Start date"
          hint="Blank: day after the current membership ends, or today"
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
      </div>

      {plan && discount.success && (
        <PriceSummary plan={plan} discountPaise={discount.data} isFirst={isFirst} />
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

/** What the member will be charged (GST invoice itself comes with billing). */
function PriceSummary({
  plan,
  discountPaise,
  isFirst,
}: {
  plan: PlanDto;
  discountPaise: number;
  isFirst: boolean;
}) {
  const joining = isFirst ? plan.joiningFeePaise : 0;
  const taxable = Math.max(0, plan.pricePaise - discountPaise) + joining;
  const gst = taxPaise(taxable, plan.taxRateBps);
  return (
    <p className="rounded-md bg-muted px-3 py-2 text-sm">
      {formatINR(plan.pricePaise)}
      {discountPaise > 0 && ` − ${formatINR(discountPaise)} discount`}
      {joining > 0 && ` + ${formatINR(joining)} joining fee`}
      {` + ${formatINR(gst)} GST (${plan.taxRateBps / 100}%) = `}
      <strong>{formatINR(taxable + gst)}</strong>
    </p>
  );
}
