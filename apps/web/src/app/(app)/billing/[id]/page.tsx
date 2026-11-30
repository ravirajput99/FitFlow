'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import {
  GST_STATES,
  PAYMENT_MODES,
  PAYMENT_MODE_LABELS,
  PERMISSIONS,
  formatINR,
  paiseToRupees,
  paymentCreateSchema,
  rupeesSchema,
  type InvoiceDto,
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
import { InvoiceBadge } from '@/components/invoice-badge';
import { api, apiJson } from '@/lib/api-client';
import { applyServerErrors } from '@/lib/form-errors';
import { formatDate, formatPhone } from '@/lib/format';
import { useCan } from '@/lib/use-me';

const stateName = (code: string | null) =>
  code ? `${code} – ${GST_STATES.find((s) => s.code === code)?.name ?? ''}` : '';
const pct = (bps: number) => `${bps / 100}%`;

export default function InvoicePage() {
  const { id } = useParams<{ id: string }>();
  const can = useCan();
  const queryClient = useQueryClient();
  const queryKey = ['invoice', id];

  const {
    data: inv,
    isPending,
    isError,
    error,
  } = useQuery({
    queryKey,
    queryFn: () => api<InvoiceDto>(`/invoices/${id}`),
  });

  const onChange = async (updated: InvoiceDto) => {
    queryClient.setQueryData(queryKey, updated);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['invoices'] }),
      queryClient.invalidateQueries({ queryKey: ['memberships', updated.memberId] }),
    ]);
  };

  const cancel = useMutation({
    mutationFn: (reason: string) =>
      api<InvoiceDto>(`/invoices/${id}/cancel`, apiJson('POST', { reason })),
    onSuccess: onChange,
  });

  if (isPending) return <p className="text-fg-muted">Loading…</p>;
  if (isError) return <p className="text-danger">{error.message}</p>;

  const intra = inv.cgstPaise > 0 || inv.sgstPaise > 0;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3 print:hidden">
        <div>
          <Link href="/billing" className="text-sm text-fg-muted hover:underline">
            ← Billing
          </Link>
          <h1 className="flex items-center gap-3 text-2xl font-semibold">
            {inv.number} <InvoiceBadge status={inv.status} />
          </h1>
        </div>
        <div className="flex gap-2">
          {can(PERMISSIONS.BILLING_REFUND) && inv.status === 'UNPAID' && (
            <Button
              variant="secondary"
              className="text-danger"
              disabled={cancel.isPending}
              onClick={() => {
                const reason = window.prompt(`Cancel invoice ${inv.number}? Reason:`);
                if (reason?.trim()) cancel.mutate(reason);
              }}
            >
              Cancel invoice
            </Button>
          )}
          <Button variant="secondary" onClick={() => window.print()}>
            <Printer size={16} aria-hidden /> Print
          </Button>
        </div>
      </div>
      {cancel.isError && <p className="text-sm text-danger">{cancel.error.message}</p>}

      {/* The printable document. */}
      <Card className="print:border-0 print:shadow-none">
        <CardContent className="flex flex-col gap-6 pt-5 text-sm">
          <div className="flex flex-wrap justify-between gap-4">
            <div>
              <div className="text-lg font-semibold">{inv.seller.name}</div>
              {inv.seller.address && <div className="text-fg-muted">{inv.seller.address}</div>}
              {inv.seller.gstin && <div>GSTIN: {inv.seller.gstin}</div>}
            </div>
            <div className="text-right">
              <div className="text-lg font-semibold uppercase tracking-wide">
                {inv.gstRegistered ? 'Tax invoice' : 'Bill of supply'}
              </div>
              <div>
                No. <span className="font-mono">{inv.number}</span>
              </div>
              <div>Date {formatDate(inv.issueDate)}</div>
              {inv.placeOfSupply && <div>Place of supply: {stateName(inv.placeOfSupply)}</div>}
            </div>
          </div>

          <div>
            <div className="text-xs uppercase tracking-wide text-fg-muted">Bill to</div>
            <div className="font-medium">{inv.buyerName}</div>
            {inv.buyerAddress && <div className="text-fg-muted">{inv.buyerAddress}</div>}
            <div className="text-fg-muted">
              Member {inv.memberCode} · {formatPhone(inv.buyerPhone)}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] text-left">
              <thead className="border-b border-border text-xs uppercase tracking-wide text-fg-muted">
                <tr>
                  <th className="py-2 pr-3 font-medium">Description</th>
                  <th className="py-2 pr-3 font-medium">SAC</th>
                  <th className="py-2 pr-3 text-right font-medium">Price</th>
                  <th className="py-2 pr-3 text-right font-medium">Discount</th>
                  <th className="py-2 pr-3 text-right font-medium">Taxable</th>
                  {intra && <th className="py-2 pr-3 text-right font-medium">CGST</th>}
                  {intra && <th className="py-2 pr-3 text-right font-medium">SGST</th>}
                  {inv.igstPaise > 0 && <th className="py-2 pr-3 text-right font-medium">IGST</th>}
                  <th className="py-2 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {inv.lines.map((l, i) => (
                  <tr key={i} className="border-b border-border">
                    <td className="py-2 pr-3">{l.description}</td>
                    <td className="py-2 pr-3">{l.sacCode}</td>
                    <td className="py-2 pr-3 text-right">{formatINR(l.pricePaise)}</td>
                    <td className="py-2 pr-3 text-right">
                      {l.discountPaise ? formatINR(l.discountPaise) : '—'}
                    </td>
                    <td className="py-2 pr-3 text-right">{formatINR(l.taxablePaise)}</td>
                    {intra && (
                      <td className="py-2 pr-3 text-right">
                        {formatINR(l.cgstPaise)}{' '}
                        <span className="text-fg-muted">@{pct(l.taxRateBps / 2)}</span>
                      </td>
                    )}
                    {intra && (
                      <td className="py-2 pr-3 text-right">
                        {formatINR(l.sgstPaise)}{' '}
                        <span className="text-fg-muted">@{pct(l.taxRateBps / 2)}</span>
                      </td>
                    )}
                    {inv.igstPaise > 0 && (
                      <td className="py-2 pr-3 text-right">
                        {formatINR(l.igstPaise)}{' '}
                        <span className="text-fg-muted">@{pct(l.taxRateBps)}</span>
                      </td>
                    )}
                    <td className="py-2 text-right">{formatINR(l.totalPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <dl className="ml-auto grid w-full max-w-xs grid-cols-2 gap-x-4 gap-y-1 tabular-nums">
            <dt className="text-fg-muted">Taxable value</dt>
            <dd className="text-right">{formatINR(inv.taxablePaise)}</dd>
            {intra && (
              <>
                <dt className="text-fg-muted">CGST</dt>
                <dd className="text-right">{formatINR(inv.cgstPaise)}</dd>
                <dt className="text-fg-muted">SGST</dt>
                <dd className="text-right">{formatINR(inv.sgstPaise)}</dd>
              </>
            )}
            {inv.igstPaise > 0 && (
              <>
                <dt className="text-fg-muted">IGST</dt>
                <dd className="text-right">{formatINR(inv.igstPaise)}</dd>
              </>
            )}
            <dt className="font-semibold">Total</dt>
            <dd className="text-right font-semibold">{formatINR(inv.totalPaise)}</dd>
            <dt className="text-fg-muted">Paid</dt>
            <dd className="text-right">{formatINR(inv.paidPaise)}</dd>
            <dt className="font-semibold">Balance due</dt>
            <dd className="text-right font-semibold">{formatINR(inv.duePaise)}</dd>
          </dl>

          {inv.status === 'CANCELLED' && (
            <p className="rounded-md bg-danger/10 px-3 py-2 text-danger">
              Cancelled on {formatDate(inv.cancelledAt)}: {inv.cancelReason}
            </p>
          )}
          {!inv.gstRegistered && (
            <p className="text-xs text-fg-muted">
              Supplier not registered under GST; no tax is charged.
            </p>
          )}
          <p className="text-xs text-fg-muted">This is a computer-generated document.</p>
        </CardContent>
      </Card>

      <Card className="print:hidden">
        <CardHeader>
          <CardTitle>Payments</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {inv.payments.length === 0 ? (
            <p className="text-sm text-fg-muted">No payments yet.</p>
          ) : (
            <ul className="divide-y divide-border rounded-md border border-border text-sm">
              {inv.payments.map((p) => (
                <li key={p.id} className="flex flex-wrap justify-between gap-2 px-4 py-2">
                  <span>
                    {formatDate(p.paidOn)} · {PAYMENT_MODE_LABELS[p.mode]}
                    {p.reference && <span className="text-fg-muted"> · {p.reference}</span>}
                  </span>
                  <span className="tabular-nums">{formatINR(p.amountPaise)}</span>
                </li>
              ))}
            </ul>
          )}
          {can(PERMISSIONS.BILLING_WRITE) && inv.duePaise > 0 && (
            <PaymentForm invoice={inv} onRecorded={onChange} />
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/** Rupees in the form, paise to the API. */
const paymentFormSchema = paymentCreateSchema.extend({ amountPaise: rupeesSchema });
type PaymentInput = z.input<typeof paymentFormSchema>;
type PaymentValues = z.output<typeof paymentFormSchema>;

function PaymentForm({
  invoice,
  onRecorded,
}: {
  invoice: InvoiceDto;
  onRecorded: (updated: InvoiceDto) => Promise<void>;
}) {
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<PaymentInput, unknown, PaymentValues>({
    resolver: zodResolver(paymentFormSchema),
    defaultValues: {
      amountPaise: paiseToRupees(invoice.duePaise),
      mode: 'UPI',
      reference: '',
      paidOn: '',
    },
  });

  const submit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await onRecorded(
        await api<InvoiceDto>(`/invoices/${invoice.id}/payments`, apiJson('POST', values)),
      );
    } catch (err) {
      setFormError(applyServerErrors(err, setError));
    }
  });

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3 border-t border-border pt-4">
      <h3 className="text-sm font-semibold">Record a payment</h3>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field id="amountPaise" label="Amount (₹) *" error={errors.amountPaise?.message}>
          <Input id="amountPaise" inputMode="decimal" {...register('amountPaise')} />
        </Field>
        <Field id="mode" label="Mode *" error={errors.mode?.message}>
          <Select id="mode" {...register('mode')}>
            {PAYMENT_MODES.map((m) => (
              <option key={m} value={m}>
                {PAYMENT_MODE_LABELS[m]}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          id="reference"
          label="Reference"
          hint="UPI ID, card slip…"
          error={errors.reference?.message}
        >
          <Input id="reference" {...register('reference')} />
        </Field>
        <Field id="paidOn" label="Date" hint="Blank = today" error={errors.paidOn?.message}>
          <Input id="paidOn" type="date" {...register('paidOn')} />
        </Field>
      </div>
      {formError && <p className="text-sm text-danger">{formError}</p>}
      <div className="flex justify-end">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Saving…' : 'Record payment'}
        </Button>
      </div>
    </form>
  );
}
