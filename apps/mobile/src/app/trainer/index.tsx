import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Pressable } from 'react-native';
import type { MemberDto, MembershipDto, Paginated } from '@fitflow/shared';
import { Body, Card, ErrorText, Heading, Loading, Muted, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { useUser } from '@/lib/auth';

/** Members assigned to this trainer, and everyone with a running PT package with them. */
export default function Clients() {
  const router = useRouter();
  const me = useUser();
  const assigned = useQuery({
    queryKey: ['members', { trainerId: me.id }],
    queryFn: () => api<Paginated<MemberDto>>(`/members?trainerId=${me.id}&pageSize=100`),
  });
  const pt = useQuery({
    queryKey: ['memberships', { trainerId: me.id }],
    queryFn: () =>
      api<Paginated<MembershipDto>>(`/memberships?trainerId=${me.id}&status=running&pageSize=100`),
  });
  const refresh = () => Promise.all([assigned.refetch(), pt.refetch()]);
  const open = (id: string) => router.push({ pathname: '/client/[id]', params: { id } });

  return (
    <Screen refreshing={assigned.isRefetching || pt.isRefetching} onRefresh={refresh}>
      <Heading>Personal training</Heading>
      {pt.isPending && <Loading />}
      <ErrorText error={pt.error} />
      {pt.data?.items.length === 0 && <Muted>No running PT packages.</Muted>}
      {pt.data?.items.map((p) => (
        <Pressable key={p.id} accessibilityRole="button" onPress={() => open(p.memberId)}>
          <Card>
            <Body bold>{p.memberName}</Body>
            <Muted>
              {p.planName} · {p.sessionsUsed} of {p.sessions} sessions used
            </Muted>
          </Card>
        </Pressable>
      ))}

      <Heading>Assigned to you</Heading>
      {assigned.isPending && <Loading />}
      <ErrorText error={assigned.error} />
      {assigned.data?.items.length === 0 && (
        <Muted>No members assigned yet. The gym picks a trainer on the member's profile.</Muted>
      )}
      {assigned.data?.items.map((m) => (
        <Pressable key={m.id} accessibilityRole="button" onPress={() => open(m.id)}>
          <Card>
            <Body bold>{m.fullName}</Body>
            <Muted>
              {m.memberCode}
              {m.currentMembership ? ` · ${m.currentMembership.planName}` : ''}
            </Muted>
          </Card>
        </Pressable>
      ))}
      {assigned.data && assigned.data.total > assigned.data.items.length && (
        <Muted>Showing the first {assigned.data.items.length}.</Muted>
      )}
    </Screen>
  );
}
