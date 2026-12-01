'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import {
  PERMISSIONS,
  addDays,
  formatINR,
  type MemberDto,
  type Paginated,
  type ReportSummaryDto,
} from '@fitflow/shared';
import { Card, CardContent, CardHeader, CardTitle, Input, buttonVariants } from '@fitflow/ui';
import { api } from '@/lib/api-client';
import { formatDate, formatPhone } from '@/lib/format';
import { useCan, useMe } from '@/lib/use-me';

export default function DashboardPage() {
  const { data: me } = useMe();
  const can = useCan();
  const canReports = can(PERMISSIONS.REPORTS_READ);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Welcome{me ? `, ${me.name.split(' ')[0]}` : ''}</h1>
        <p className="text-sm text-fg-muted">{me?.gymName}</p>
      </div>
      {canReports ? <OwnerSummary /> : <RecentMembers enabled={can(PERMISSIONS.MEMBERS_READ)} />}
    </div>
  );
}

function Stat({ label, value, href }: { label: string; value: string | number; href?: string }) {
  const body = (
    <CardHeader>
      <p className="text-sm text-fg-muted">{label}</p>
      <p className="text-2xl font-semibold tabular-nums">{value}</p>
    </CardHeader>
  );
  return (
    <Card>
      {href ? (
        <Link href={href} className="block hover:bg-muted/50">
          {body}
        </Link>
      ) : (
        body
      )}
    </Card>
  );
}

/** Owner/manager view: today's numbers, who to call about renewing, and the payments export. */
function OwnerSummary() {
  const {
    data: s,
    isError,
    error,
  } = useQuery({
    queryKey: ['reports', 'summary'],
    queryFn: () => api<ReportSummaryDto>('/reports/summary'),
  });
  if (isError) return <p className="text-danger">{error.message}</p>;
  if (!s) return <p className="text-fg-muted">Loading…</p>;

  return (
    <>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Active members" value={s.activeMembers} href="/members" />
        <Stat label="Check-ins today" value={s.checkInsToday} href="/attendance" />
        <Stat label="Collected today" value={formatINR(s.collections.todayPaise)} />
        <Stat label="Collected this month" value={formatINR(s.collections.monthPaise)} />
        <Stat
          label={`Dues (${s.dues.count} invoices)`}
          value={formatINR(s.dues.totalPaise)}
          href="/billing"
        />
        <Stat label="Follow-ups due" value={s.followUpsDue} href="/enquiries" />
        <Stat label="Reminders sent today" value={s.remindersToday} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Ending in the next 7 days, not renewed</CardTitle>
        </CardHeader>
        <CardContent>
          {s.expiringSoon.length === 0 ? (
            <p className="text-sm text-fg-muted">No one. Everyone is renewed.</p>
          ) : (
            <ul className="divide-y divide-border">
              {s.expiringSoon.map((m) => (
                <li
                  key={m.membershipId}
                  className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2 text-sm"
                >
                  <Link
                    href={`/members/${m.memberId}`}
                    className="font-medium text-primary hover:underline"
                  >
                    {m.memberName}
                  </Link>
                  <span className="text-fg-muted">{formatPhone(m.phone)}</span>
                  <span>{m.planName}</span>
                  <span className="ml-auto">ends {formatDate(m.endDate)}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <PaymentsExport today={s.today} />
    </>
  );
}

function PaymentsExport({ today }: { today: string }) {
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Export payments</CardTitle>
        <p className="text-sm text-fg-muted">
          A CSV file that opens in Excel, for your accountant.
        </p>
      </CardHeader>
      <CardContent className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm">
          From
          <Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          To
          <Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
        </label>
        <a
          href={`/api/v1/reports/payments.csv?from=${from}&to=${to}`}
          download={`payments-${from}-to-${to}.csv`}
          className={buttonVariants({ variant: 'secondary' })}
        >
          Download CSV
        </a>
        <button
          type="button"
          className="text-sm text-primary hover:underline"
          onClick={() => {
            setFrom(addDays(today, -6));
            setTo(today);
          }}
        >
          Last 7 days
        </button>
      </CardContent>
    </Card>
  );
}

function RecentMembers({ enabled }: { enabled: boolean }) {
  const recent = useQuery({
    queryKey: ['members', { page: 1, pageSize: 5 }],
    queryFn: () => api<Paginated<MemberDto>>('/members?page=1&pageSize=5'),
    enabled,
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Recently added members</CardTitle>
      </CardHeader>
      <CardContent>
        {!enabled && (
          <p className="text-sm text-fg-muted">You don&apos;t have access to members.</p>
        )}
        {recent.data?.items.length === 0 && (
          <p className="text-sm text-fg-muted">No members yet.</p>
        )}
        <ul className="divide-y divide-border">
          {recent.data?.items.map((m) => (
            <li key={m.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <Link href={`/members/${m.id}`} className="font-medium text-primary hover:underline">
                {m.fullName}
              </Link>
              <span className="text-fg-muted">{formatPhone(m.phone)}</span>
              <span className="hidden text-fg-muted sm:inline">{formatDate(m.joinedAt)}</span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
