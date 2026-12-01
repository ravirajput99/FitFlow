import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { BOOKING_WINDOW_DAYS, type ClassSessionDto } from '@fitflow/shared';
import {
  Body,
  Button,
  Card,
  ErrorText,
  Heading,
  Loading,
  Muted,
  Screen,
  colors,
} from '@/components/ui';
import { api, post } from '@/lib/api';
import { localDate, shortDay } from '@/lib/format';

const DAYS = Array.from({ length: BOOKING_WINDOW_DAYS + 1 }, (_, i) => localDate(i));

export default function Classes() {
  const queryClient = useQueryClient();
  const [date, setDate] = useState(DAYS[0]!);
  const key = ['me', 'classes', date];
  const { data, error, isPending, isRefetching, refetch } = useQuery({
    queryKey: key,
    queryFn: () => api<ClassSessionDto[]>(`/me/classes?date=${date}`),
  });
  const change = useMutation({
    mutationFn: (s: ClassSessionDto) =>
      s.myBooking
        ? post(`/me/class-bookings/${s.myBooking.id}/cancel`)
        : post(`/me/classes/${s.classId}/book`, { date }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  });

  return (
    <Screen refreshing={isRefetching} onRefresh={refetch}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {DAYS.map((d) => (
            <Pressable
              key={d}
              accessibilityRole="button"
              accessibilityState={{ selected: d === date }}
              onPress={() => setDate(d)}
              style={{
                paddingHorizontal: 14,
                paddingVertical: 8,
                borderRadius: 999,
                borderWidth: 1,
                borderColor: colors.border,
                backgroundColor: d === date ? colors.primary : colors.card,
              }}
            >
              <Text style={{ color: d === date ? '#FFFFFF' : colors.text }}>{shortDay(d)}</Text>
            </Pressable>
          ))}
        </View>
      </ScrollView>

      {isPending && <Loading />}
      <ErrorText error={error ?? change.error} />
      {data?.length === 0 && <Muted>No classes on this day.</Muted>}
      {data?.map((s) => {
        const left = Math.max(s.capacity - s.booked, 0);
        const mine = s.myBooking?.status;
        return (
          <Card key={s.classId}>
            <Heading>
              {s.startTime} · {s.name}
            </Heading>
            <Muted>
              {s.durationMin} min{s.trainerName ? ` · ${s.trainerName}` : ''} ·{' '}
              {left
                ? `${left} places left`
                : `Full${s.waitlisted ? `, ${s.waitlisted} waiting` : ''}`}
            </Muted>
            {mine && (
              <Body bold>{mine === 'BOOKED' ? "You're booked" : "You're on the waitlist"}</Body>
            )}
            <Button
              title={mine ? 'Cancel' : left ? 'Book' : 'Join waitlist'}
              variant={mine ? 'danger' : 'primary'}
              busy={change.isPending && change.variables?.classId === s.classId}
              onPress={() => change.mutate(s)}
            />
          </Card>
        );
      })}
    </Screen>
  );
}
