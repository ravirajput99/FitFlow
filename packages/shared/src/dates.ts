/**
 * Date-only values ("YYYY-MM-DD"): membership start/end dates, dates of birth, etc.
 * They are stepped and compared as UTC midnights so time zones and DST never shift a day.
 * Plain string comparison (a < b) works for this format.
 */
const DAY_MS = 24 * 60 * 60 * 1000;

const toMs = (date: string) => Date.parse(`${date}T00:00:00Z`);

/** Today's date in a time zone, e.g. todayIn('Asia/Kolkata') -> "2026-11-27". */
export function todayIn(timeZone: string, now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function addDays(date: string, days: number): string {
  return new Date(toMs(date) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Whole days from `from` to `to` (negative if `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((toMs(to) - toMs(from)) / DAY_MS);
}

/** Postgres DATE column (Prisma gives a UTC-midnight Date) -> "YYYY-MM-DD". */
export function toDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** "YYYY-MM-DD" -> Date for a Prisma DATE column. */
export function fromDateOnly(date: string): Date {
  return new Date(toMs(date));
}

/** Current time of day in a time zone, "HH:MM" (24 h), e.g. for "has the class started?". */
export function timeIn(timeZone: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(now);
}

/** Day of the week of a "YYYY-MM-DD" date: 0 = Sunday … 6 = Saturday. */
export function dayOfWeek(date: string): number {
  return new Date(toMs(date)).getUTCDay();
}
