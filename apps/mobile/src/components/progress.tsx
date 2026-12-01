import type { MeasurementDto } from '@fitflow/shared';
import { formatDate } from '@/lib/format';
import { Body, Card, Heading, Muted, Row } from './ui';

const LABELS = [
  ['weightKg', 'Weight', 'kg'],
  ['bmi', 'BMI', ''],
  ['bodyFatPct', 'Body fat', '%'],
  ['waistCm', 'Waist', 'cm'],
  ['chestCm', 'Chest', 'cm'],
  ['hipsCm', 'Hips', 'cm'],
  ['armCm', 'Arm', 'cm'],
  ['thighCm', 'Thigh', 'cm'],
] as const;

/** Measurements newest first, with the weight change since the first entry. */
export function ProgressList({ entries }: { entries: MeasurementDto[] }) {
  const weights = entries.filter((m) => m.weightKg !== null);
  const change = weights.length > 1 ? weights[0]!.weightKg! - weights.at(-1)!.weightKg! : null;
  return (
    <>
      {change !== null && (
        <Card>
          <Heading>
            Weight {change > 0 ? 'up' : 'down'} {Math.abs(change).toFixed(1)} kg
          </Heading>
          <Muted>since {formatDate(weights.at(-1)!.date)}</Muted>
        </Card>
      )}
      {entries.length === 0 && <Muted>No measurements yet.</Muted>}
      {entries.map((m) => (
        <Card key={m.id}>
          <Body bold>{formatDate(m.date)}</Body>
          {LABELS.filter(([f]) => m[f] !== null).map(([f, label, unit]) => (
            <Row key={f} label={label} value={`${m[f]} ${unit}`.trim()} />
          ))}
          {m.notes && <Muted>{m.notes}</Muted>}
        </Card>
      ))}
    </>
  );
}
