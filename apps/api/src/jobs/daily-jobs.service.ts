import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { systemTransaction, type Prisma } from '@fitflow/db';
import { addDays, formatINR, fromDateOnly, todayIn } from '@fitflow/shared';
import { env } from '../config/env';
import { expiringWithoutRenewal } from '../memberships/expiring';
import { MessageSender } from '../notifications/message-sender';
import { PrismaService } from '../prisma/prisma.service';

const HOUR_MS = 60 * 60 * 1000;
const SEND_BATCH = 500;
/** Reminders are only queued between 9 am and 9 pm gym time. */
const SEND_FROM_HOUR = 9;
const SEND_UNTIL_HOUR = 21;
/** Days before a membership ends to remind; days after an invoice to chase dues. */
const RENEWAL_DAYS_BEFORE = [7, 1];
const DUES_DAYS_AFTER = [3, 10];

type Tx = Prisma.TransactionClient;
type GymRef = { id: string; name: string; timezone: string };

function hourIn(timeZone: string, now: Date): number {
  return Number(
    new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(now),
  );
}

/** "MM-DD" birthdays to greet today. On 28 Feb of a non-leap year, 29 Feb birthdays too. */
export function birthdayKeys(today: string): string[] {
  const year = Number(today.slice(0, 4));
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  return today.slice(5) === '02-28' && !leap ? ['02-28', '02-29'] : [today.slice(5)];
}

const dayMonth = (date: string) =>
  new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
    fromDateOnly(date),
  );

/**
 * Hourly background work: marks memberships EXPIRED, queues renewal / dues / birthday
 * reminders (one per member, kind and day) and sends them through the MessageSender.
 *
 * shortcut: runs on a timer inside every API process (safe to run twice, but each process
 * does the work); move to BullMQ when Redis is added or when running several API instances.
 */
@Injectable()
export class DailyJobsService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('DailyJobs');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly messages: MessageSender,
  ) {}

  onApplicationBootstrap() {
    if (env().NODE_ENV === 'test') return; // tests call run() directly
    const tick = () => this.run().catch((err: Error) => this.logger.error(err.message, err.stack));
    void tick();
    this.timer = setInterval(tick, HOUR_MS);
  }

  onApplicationShutdown() {
    clearInterval(this.timer);
  }

  async run(now = new Date()): Promise<{ expired: number; queued: number; sent: number }> {
    // One statement for all gyms; each gym's "today" is in its own time zone.
    const expired = await systemTransaction(
      this.prisma,
      (tx) => tx.$executeRaw`
        UPDATE "Membership" m SET "status" = 'EXPIRED', "updatedAt" = now()
        FROM "Gym" g
        WHERE m."gymId" = g."id" AND m."status" = 'ACTIVE'
          AND m."endDate" < (${now}::timestamptz AT TIME ZONE g."timezone")::date`,
    );

    // One short transaction per gym, so a slow or broken gym never blocks the others.
    // Running twice (two processes) is safe: reminders are unique per member, kind and day.
    let queued = 0;
    const gyms = await this.prisma.system.gym.findMany({
      where: { status: { not: 'SUSPENDED' } },
      select: { id: true, name: true, timezone: true },
    });
    for (const gym of gyms) {
      const hour = hourIn(gym.timezone, now);
      if (hour < SEND_FROM_HOUR || hour >= SEND_UNTIL_HOUR) continue;
      try {
        queued += await systemTransaction(this.prisma, (tx) =>
          queueReminders(tx, gym, todayIn(gym.timezone, now)),
        );
      } catch (err) {
        this.logger.error(`Queueing reminders for gym ${gym.id} failed: ${(err as Error).message}`);
      }
    }
    return { expired, queued, sent: await this.sendPending() };
  }

  /**
   * Sends every pending reminder, in batches. Each one is claimed before sending, so two
   * processes never send the same reminder.
   */
  private async sendPending(): Promise<number> {
    const db = this.prisma.system;
    let sent = 0;
    for (;;) {
      const batch = await db.reminder.findMany({
        where: { status: 'PENDING' },
        orderBy: { createdAt: 'asc' },
        take: SEND_BATCH,
      });
      for (const r of batch) {
        const claimed = await db.reminder.updateMany({
          where: { id: r.id, status: 'PENDING' },
          data: { status: 'SENT', sentAt: new Date() },
        });
        if (!claimed.count) continue;
        try {
          await this.messages.send(r.phone, r.message);
          sent++;
        } catch (err) {
          await db.reminder.update({ where: { id: r.id }, data: { status: 'FAILED' } });
          this.logger.warn(`Reminder ${r.id} failed: ${(err as Error).message}`);
        }
      }
      if (batch.length < SEND_BATCH) return sent;
    }
  }
}

/** Queues today's reminders for one gym. Duplicates (same member, kind, day) are skipped. */
async function queueReminders(tx: Tx, gym: GymRef, today: string): Promise<number> {
  const date = fromDateOnly(today);
  const rows: Prisma.ReminderCreateManyInput[] = [];
  const add = (
    memberId: string,
    phone: string,
    kind: 'RENEWAL' | 'DUES' | 'BIRTHDAY',
    message: string,
  ) => rows.push({ gymId: gym.id, memberId, phone, kind, date, message });

  for (const days of RENEWAL_DAYS_BEFORE) {
    const end = addDays(today, days);
    for (const m of await expiringWithoutRenewal(tx, gym.id, end, end)) {
      add(
        m.memberId,
        m.phone,
        'RENEWAL',
        `Hi ${m.memberName.split(' ')[0]}, your ${m.planName} membership at ${gym.name} ends on ${dayMonth(end)}. Renew at the front desk to keep training.`,
      );
    }
  }

  const overdue = await tx.invoice.findMany({
    where: {
      gymId: gym.id,
      status: { in: ['UNPAID', 'PARTLY_PAID'] },
      issueDate: { in: DUES_DAYS_AFTER.map((d) => fromDateOnly(addDays(today, -d))) },
      member: { deletedAt: null },
    },
    select: { memberId: true },
  });
  if (overdue.length) {
    // Remind about everything the member owes, not just the invoice that triggered it.
    const owed = await tx.invoice.groupBy({
      by: ['memberId'],
      where: {
        gymId: gym.id,
        memberId: { in: overdue.map((i) => i.memberId) },
        status: { in: ['UNPAID', 'PARTLY_PAID'] },
      },
      _sum: { totalPaise: true, paidPaise: true },
    });
    const members = await tx.member.findMany({
      where: { id: { in: owed.map((o) => o.memberId) } },
      select: { id: true, firstName: true, phone: true },
    });
    for (const o of owed) {
      const m = members.find((x) => x.id === o.memberId)!;
      const due = (o._sum.totalPaise ?? 0) - (o._sum.paidPaise ?? 0);
      add(
        m.id,
        m.phone,
        'DUES',
        `Hi ${m.firstName}, ${formatINR(due)} is due at ${gym.name}. Please pay at the front desk.`,
      );
    }
  }

  const birthdays = await tx.$queryRaw<{ id: string; firstName: string; phone: string }[]>`
    SELECT "id", "firstName", "phone" FROM "Member"
    WHERE "gymId" = ${gym.id} AND "deletedAt" IS NULL
      AND to_char("dateOfBirth", 'MM-DD') = ANY(${birthdayKeys(today)})`;
  for (const m of birthdays) {
    add(
      m.id,
      m.phone,
      'BIRTHDAY',
      `Happy birthday, ${m.firstName}! Have a great workout today. – ${gym.name}`,
    );
  }

  if (!rows.length) return 0;
  return (await tx.reminder.createMany({ data: rows, skipDuplicates: true })).count;
}
