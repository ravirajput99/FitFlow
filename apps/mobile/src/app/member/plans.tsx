import { useQuery } from '@tanstack/react-query';
import type { ProgramDto } from '@fitflow/shared';
import { ProgramCard } from '@/components/program';
import { ErrorText, Loading, Screen } from '@/components/ui';
import { api } from '@/lib/api';

export default function Plans() {
  const { data, error, isPending, isRefetching, refetch } = useQuery({
    queryKey: ['me', 'plans'],
    queryFn: () => api<{ workout: ProgramDto | null; diet: ProgramDto | null }>('/me/plans'),
  });
  if (isPending) return <Loading />;
  if (!data) return <ErrorText error={error} />;
  return (
    <Screen refreshing={isRefetching} onRefresh={refetch}>
      <ProgramCard title="Workout" program={data.workout} />
      <ProgramCard title="Diet" program={data.diet} />
    </Screen>
  );
}
