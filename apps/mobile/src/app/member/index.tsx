import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { formatINR, type MemberHomeDto } from '@fitflow/shared';
import {
  Body,
  Button,
  Card,
  ErrorText,
  Heading,
  Loading,
  Muted,
  Row,
  Screen,
  Title,
  colors,
} from '@/components/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';

const STATUS: Record<string, { label: string; color: string }> = {
  ACTIVE: { label: 'Active', color: colors.success },
  UPCOMING: { label: 'Starts soon', color: colors.primary },
  FROZEN: { label: 'Frozen', color: colors.warning },
  EXPIRED: { label: 'Expired', color: colors.danger },
  CANCELLED: { label: 'Cancelled', color: colors.muted },
};

export default function MemberHome() {
  const router = useRouter();
  const { data, error, isPending, isRefetching, refetch } = useQuery({
    queryKey: ['me', 'home'],
    queryFn: () => api<MemberHomeDto>('/me/home'),
  });
  if (isPending) return <Loading />;
  if (!data) return <ErrorText error={error} />;
  const m = data.membership;
  const status = m && STATUS[m.displayStatus];

  return (
    <Screen refreshing={isRefetching} onRefresh={refetch}>
      <Title>Hi, {data.member.fullName.split(' ')[0]}</Title>
      <Muted>
        {data.gym.name} · {data.member.memberCode}
        {data.gym.openingHours ? `\n${data.gym.openingHours}` : ''}
      </Muted>

      <Card>
        <Heading>Membership</Heading>
        {m && status ? (
          <>
            <Body bold>{m.planName}</Body>
            <Body>
              <Body bold>{status.label}</Body>
              {m.daysLeft !== null ? ` · ${m.daysLeft} days left` : ''}
            </Body>
            <Row label="Valid" value={`${formatDate(m.startDate)} – ${formatDate(m.endDate)}`} />
          </>
        ) : (
          <Muted>No membership yet. Ask at the front desk.</Muted>
        )}
        {data.duePaise > 0 && <Row label="To pay" value={formatINR(data.duePaise)} />}
        {data.trainerName && <Row label="Your trainer" value={data.trainerName} />}
        <Row label="Last visit" value={formatDate(data.lastCheckInAt)} />
        {m?.displayStatus === 'ACTIVE' && (
          <Button title="Show my check-in code" onPress={() => router.push('/member/check-in')} />
        )}
      </Card>

      {data.ptPackages.map((p) => (
        <Card key={p.id}>
          <Heading>Personal training</Heading>
          <Body bold>{p.planName}</Body>
          {p.trainerName && <Row label="Trainer" value={p.trainerName} />}
          <Row label="Sessions used" value={`${p.sessionsUsed} of ${p.sessions}`} />
          <Row label="Use by" value={formatDate(p.endDate)} />
        </Card>
      ))}
    </Screen>
  );
}
