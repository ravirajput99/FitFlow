import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';
import {
  measurementCreateSchema,
  type MeasurementDto,
  type MemberDto,
  type MembershipDto,
  type Paginated,
  type ProgramDto,
} from '@fitflow/shared';
import { ProgramCard } from '@/components/program';
import { ProgressList } from '@/components/progress';
import {
  Body,
  Button,
  Card,
  ErrorText,
  Heading,
  Input,
  Loading,
  Muted,
  Row,
  Screen,
} from '@/components/ui';
import { api, post } from '@/lib/api';

/** A trainer's view of one client: PT sessions, plans and progress. */
export default function Client() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const queryClient = useQueryClient();
  const member = useQuery({
    queryKey: ['member', id],
    queryFn: () => api<MemberDto>(`/members/${id}`),
  });
  const memberships = useQuery({
    queryKey: ['memberships', id],
    queryFn: () => api<Paginated<MembershipDto>>(`/memberships?memberId=${id}&pageSize=50`),
  });
  const programs = useQuery({
    queryKey: ['programs', 'member', id],
    queryFn: () => api<Paginated<ProgramDto>>(`/programs?memberId=${id}&pageSize=50`),
  });
  const logSession = useMutation({
    mutationFn: (membershipId: string) =>
      post<MembershipDto>(`/memberships/${membershipId}/sessions`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['memberships'] }),
  });

  if (member.isPending) return <Loading />;
  if (!member.data) return <ErrorText error={member.error} />;
  const m = member.data;
  const pt = memberships.data?.items.filter(
    (x) => x.planKind === 'PT' && x.displayStatus === 'ACTIVE',
  );
  const current = (kind: ProgramDto['kind']) =>
    programs.data?.items.find((p) => p.kind === kind && p.isActive) ?? null;

  return (
    <Screen>
      <Stack.Screen options={{ title: m.fullName }} />
      <Card>
        <Heading>{m.fullName}</Heading>
        <Muted>{m.memberCode}</Muted>
        {m.medicalNotes && (
          <>
            <Body bold>Health notes</Body>
            <Body>{m.medicalNotes}</Body>
          </>
        )}
      </Card>

      {pt?.map((p) => (
        <Card key={p.id}>
          <Heading>{p.planName}</Heading>
          <Row label="Sessions used" value={`${p.sessionsUsed} of ${p.sessions}`} />
          {p.sessionsUsed < (p.sessions ?? 0) && (
            <Button
              title="Log today's session"
              busy={logSession.isPending}
              onPress={() => logSession.mutate(p.id)}
            />
          )}
        </Card>
      ))}
      <ErrorText error={logSession.error} />

      <ProgramCard title="Workout" program={current('WORKOUT')} empty="No workout plan yet." />
      <ProgramCard title="Diet" program={current('DIET')} empty="No diet plan yet." />
      <GivePlan memberId={id} />

      <AddMeasurement memberId={id} />
      <Measurements memberId={id} />
    </Screen>
  );
}

/** Copies a template to the member; it replaces their current plan of that kind. */
function GivePlan({ memberId }: { memberId: string }) {
  const queryClient = useQueryClient();
  const templates = useQuery({
    queryKey: ['programs', 'templates', 'all'],
    queryFn: () => api<Paginated<ProgramDto>>('/programs?pageSize=100'),
  });
  const give = useMutation({
    mutationFn: (t: ProgramDto) =>
      post<ProgramDto>('/programs', {
        kind: t.kind,
        name: t.name,
        notes: t.notes,
        content: t.content,
        memberId,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['programs', 'member', memberId] }),
  });
  if (!templates.data?.items.length) return null;
  return (
    <Card>
      <Heading>Give a plan</Heading>
      <Muted>From your gym's templates. Edit plans in detail on the web panel.</Muted>
      {templates.data.items.map((t) => (
        <Button
          key={t.id}
          variant="secondary"
          title={`${t.kind === 'WORKOUT' ? 'Workout' : 'Diet'}: ${t.name}`}
          busy={give.isPending && give.variables?.id === t.id}
          onPress={() =>
            Alert.alert(t.name, 'This replaces the current plan of this kind.', [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Give plan', onPress: () => give.mutate(t) },
            ])
          }
        />
      ))}
      <ErrorText error={give.error} />
    </Card>
  );
}

function AddMeasurement({ memberId }: { memberId: string }) {
  const queryClient = useQueryClient();
  const [values, setValues] = useState({ weightKg: '', bodyFatPct: '', waistCm: '', notes: '' });
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (body: unknown) => post<MeasurementDto>(`/members/${memberId}/measurements`, body),
    onSuccess: () => {
      setValues({ weightKg: '', bodyFatPct: '', waistCm: '', notes: '' });
      return queryClient.invalidateQueries({ queryKey: ['measurements', memberId] });
    },
  });
  const field = (key: keyof typeof values, label: string, numeric = true) => (
    <Input
      label={label}
      value={values[key]}
      keyboardType={numeric ? 'decimal-pad' : 'default'}
      onChangeText={(v) => setValues((s) => ({ ...s, [key]: v }))}
    />
  );
  return (
    <Card>
      <Heading>Add today's measurements</Heading>
      {field('weightKg', 'Weight (kg)')}
      {field('bodyFatPct', 'Body fat (%)')}
      {field('waistCm', 'Waist (cm)')}
      {field('notes', 'Notes', false)}
      <Button
        title="Save"
        busy={save.isPending}
        onPress={() => {
          const parsed = measurementCreateSchema.safeParse(values);
          setError(parsed.success ? null : (parsed.error.issues[0]?.message ?? 'Check the values'));
          if (parsed.success) save.mutate(parsed.data);
        }}
      />
      <ErrorText error={error ?? save.error} />
    </Card>
  );
}

function Measurements({ memberId }: { memberId: string }) {
  const { data, error, isPending } = useQuery({
    queryKey: ['measurements', memberId],
    queryFn: () => api<MeasurementDto[]>(`/members/${memberId}/measurements`),
  });
  if (isPending) return <Loading />;
  return (
    <>
      <Heading>Progress</Heading>
      <ErrorText error={error} />
      {data && <ProgressList entries={data} />}
    </>
  );
}
