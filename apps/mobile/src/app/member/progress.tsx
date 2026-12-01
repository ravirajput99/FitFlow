import { useQuery } from '@tanstack/react-query';
import type { MeasurementDto } from '@fitflow/shared';
import { ProgressList } from '@/components/progress';
import { ErrorText, Loading, Screen } from '@/components/ui';
import { api } from '@/lib/api';

export default function Progress() {
  const { data, error, isPending, isRefetching, refetch } = useQuery({
    queryKey: ['me', 'progress'],
    queryFn: () => api<MeasurementDto[]>('/me/progress'),
  });
  if (isPending) return <Loading />;
  if (!data) return <ErrorText error={error} />;
  return (
    <Screen refreshing={isRefetching} onRefresh={refetch}>
      <ProgressList entries={data} />
    </Screen>
  );
}
