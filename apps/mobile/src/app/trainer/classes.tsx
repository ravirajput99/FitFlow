import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { ClassBookingDto, ClassSessionDto } from '@fitflow/shared';
import { Body, Button, Card, ErrorText, Heading, Loading, Muted, Screen } from '@/components/ui';
import { api } from '@/lib/api';

/** Today's classes (gym date) and who is booked. */
export default function TodayClasses() {
  const { data, error, isPending, isRefetching, refetch } = useQuery({
    queryKey: ['class-schedule', 'today'],
    queryFn: () => api<ClassSessionDto[]>('/classes/schedule'),
  });
  if (isPending) return <Loading />;
  return (
    <Screen refreshing={isRefetching} onRefresh={refetch}>
      <ErrorText error={error} />
      {data?.length === 0 && <Muted>No classes today.</Muted>}
      {data?.map((s) => (
        <Session key={s.classId} session={s} />
      ))}
    </Screen>
  );
}

function Session({ session: s }: { session: ClassSessionDto }) {
  const [open, setOpen] = useState(false);
  const roster = useQuery({
    queryKey: ['class-roster', s.classId, s.date],
    queryFn: () => api<ClassBookingDto[]>(`/classes/${s.classId}/bookings?date=${s.date}`),
    enabled: open,
  });
  return (
    <Card>
      <Heading>
        {s.startTime} · {s.name}
      </Heading>
      <Muted>
        {s.booked} of {s.capacity} booked{s.waitlisted ? ` · ${s.waitlisted} waiting` : ''}
      </Muted>
      <Button
        title={open ? 'Hide list' : 'Who is coming'}
        variant="secondary"
        onPress={() => setOpen((v) => !v)}
      />
      {open && roster.isPending && <Loading />}
      {open &&
        roster.data?.map((b) => (
          <Body key={b.id}>
            {b.memberName} ({b.memberCode}){b.status === 'WAITLIST' ? ' · waitlist' : ''}
          </Body>
        ))}
      <ErrorText error={roster.error} />
    </Card>
  );
}
