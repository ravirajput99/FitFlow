'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRef, useState, type FormEvent } from 'react';
import {
  PERMISSIONS,
  formatINR,
  type CheckInDto,
  type CheckInResultDto,
  type Paginated,
} from '@fitflow/shared';
import { Button, Card, CardContent, CardHeader, CardTitle, Input, cn } from '@fitflow/ui';
import { api, apiJson } from '@/lib/api-client';
import { formatDate } from '@/lib/format';
import { useCan } from '@/lib/use-me';

const time = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit' });

/** Front-desk check-in. Works with USB barcode/QR scanners: they type the code and press Enter. */
export default function AttendancePage() {
  const can = useCan();
  const queryClient = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState('');
  const [date, setDate] = useState('');

  const list = useQuery({
    queryKey: ['attendance', { date }],
    queryFn: () =>
      api<Paginated<CheckInDto>>(`/attendance?pageSize=100${date ? `&date=${date}` : ''}`),
  });

  const checkIn = useMutation({
    mutationFn: (value: string) =>
      api<CheckInResultDto>('/attendance', apiJson('POST', { code: value })),
    onSettled: async () => {
      setCode('');
      input.current?.focus();
      await queryClient.invalidateQueries({ queryKey: ['attendance'] });
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (code.trim()) checkIn.mutate(code.trim());
  };
  const result = checkIn.data;

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-semibold">Attendance</h1>
        <p className="text-sm text-fg-muted">
          Check members in by member code or mobile number. Only running memberships get in.
        </p>
      </div>

      {can(PERMISSIONS.ATTENDANCE_WRITE) && (
        <Card>
          <CardContent className="flex flex-col gap-4 pt-5">
            <form onSubmit={submit} className="flex flex-wrap gap-3">
              <label htmlFor="code" className="sr-only">
                Member code or mobile number
              </label>
              <Input
                id="code"
                ref={input}
                autoFocus
                autoComplete="off"
                placeholder="Scan or type member code / mobile"
                className="h-12 max-w-md flex-1 text-lg"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
              <Button type="submit" className="h-12" disabled={checkIn.isPending}>
                Check in
              </Button>
            </form>

            {checkIn.isError && (
              <p role="alert" className="rounded-md bg-danger/10 px-4 py-3 text-danger">
                {checkIn.error.message}
              </p>
            )}
            {result && !checkIn.isError && (
              <div
                role="status"
                className={cn(
                  'rounded-md px-4 py-3',
                  result.duePaise ? 'bg-warning/15' : 'bg-success/10',
                )}
              >
                <p className="font-medium">
                  {result.repeat ? 'Already checked in: ' : 'Welcome, '}
                  <Link href={`/members/${result.memberId}`} className="hover:underline">
                    {result.memberName}
                  </Link>{' '}
                  <span className="font-mono text-sm">({result.memberCode})</span>
                </p>
                <p className="text-sm">
                  {result.membership.planName} · {result.membership.daysLeft} days left (till{' '}
                  {formatDate(result.membership.endDate)})
                  {!!result.duePaise && (
                    <strong className="text-warning"> · {formatINR(result.duePaise)} due</strong>
                  )}
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
          <CardTitle>
            {date ? formatDate(date) : 'Today'}
            {list.data && ` · ${list.data.total} check-ins`}
          </CardTitle>
          <label className="flex items-center gap-2 text-sm">
            Day
            <Input
              type="date"
              className="h-9 w-auto"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
        </CardHeader>
        <CardContent>
          {list.isError && <p className="text-sm text-danger">{list.error.message}</p>}
          {list.data?.items.length === 0 && (
            <p className="text-sm text-fg-muted">No check-ins yet.</p>
          )}
          <ul className="divide-y divide-border">
            {list.data?.items.map((c) => (
              <li key={c.id} className="flex items-center gap-3 py-2 text-sm">
                <span className="w-20 tabular-nums text-fg-muted">
                  {time.format(new Date(c.at))}
                </span>
                <Link
                  href={`/members/${c.memberId}`}
                  className="font-medium text-primary hover:underline"
                >
                  {c.memberName}
                </Link>
                <span className="font-mono text-xs text-fg-muted">{c.memberCode}</span>
              </li>
            ))}
          </ul>
          {list.data && list.data.total > list.data.items.length && (
            <p className="pt-2 text-xs text-fg-muted">Showing the latest 100.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
