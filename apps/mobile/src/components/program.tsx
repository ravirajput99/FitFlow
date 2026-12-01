import { View } from 'react-native';
import type { ProgramDto } from '@fitflow/shared';
import { Body, Card, Heading, Muted } from './ui';

/** A workout (days → exercises) or diet (meals), read-only. Shared by members and trainers. */
export function ProgramCard({
  title,
  program,
  empty = 'None yet. Your trainer will add one.',
}: {
  title: string;
  program: ProgramDto | null;
  empty?: string;
}) {
  return (
    <Card>
      <Heading>{title}</Heading>
      {!program ? (
        <Muted>{empty}</Muted>
      ) : (
        <>
          <Body bold>{program.name}</Body>
          {program.notes && <Muted>{program.notes}</Muted>}
          {program.kind === 'WORKOUT'
            ? program.content.days.map((day, d) => (
                <View key={d} style={{ gap: 2, marginTop: 6 }}>
                  <Body bold>{day.name}</Body>
                  {day.exercises.map((e, i) => (
                    <Body key={i}>
                      • {e.name}: {e.sets} × {e.reps}
                      {e.restSec ? `, rest ${e.restSec}s` : ''}
                      {e.notes ? ` (${e.notes})` : ''}
                    </Body>
                  ))}
                </View>
              ))
            : program.content.meals.map((meal, i) => (
                <View key={i} style={{ gap: 2, marginTop: 6 }}>
                  <Body bold>
                    {meal.name}
                    {meal.time ? ` · ${meal.time}` : ''}
                  </Body>
                  <Body>{meal.items}</Body>
                </View>
              ))}
        </>
      )}
    </Card>
  );
}
