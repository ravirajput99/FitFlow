import { useQuery } from '@tanstack/react-query';
import { View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import type { CheckInCodeDto } from '@fitflow/shared';
import { Card, ErrorText, Heading, Loading, Muted, Screen } from '@/components/ui';
import { api } from '@/lib/api';

/** The code is valid for 2 minutes, so fetch a fresh one every minute while open. */
export default function CheckIn() {
  const { data, error, isPending } = useQuery({
    queryKey: ['me', 'check-in-code'],
    queryFn: () => api<CheckInCodeDto>('/me/check-in-code'),
    refetchInterval: 60_000,
    staleTime: 0,
  });
  return (
    <Screen>
      <Card>
        <Heading>Show this at the front desk</Heading>
        <Muted>The desk scans it to check you in. It changes every minute.</Muted>
        <View style={{ alignItems: 'center', paddingVertical: 16 }}>
          {isPending ? <Loading /> : data && <QRCode value={data.code} size={240} quietZone={12} />}
        </View>
        <ErrorText error={error} />
      </Card>
    </Screen>
  );
}
