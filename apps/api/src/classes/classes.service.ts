import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { ClassBooking, GymClass, Prisma } from '@fitflow/db';
import {
  BOOKING_WINDOW_DAYS,
  addDays,
  dayOfWeek,
  fromDateOnly,
  timeIn,
  toDateOnly,
  type ClassBookingDto,
  type ClassCreate,
  type ClassDto,
  type ClassSessionDto,
  type ClassUpdate,
} from '@fitflow/shared';
import { AuditService } from '../audit/audit.service';
import { fieldError } from '../common/zod';
import { TenantDbService } from '../prisma/tenant-db.service';
import { assertActiveTrainer } from '../staff/trainers';

const WITH_TRAINER = { trainer: { select: { name: true } } } as const;
const WITH_MEMBER = {
  member: { select: { firstName: true, lastName: true, memberCode: true } },
} as const;

type ClassRow = GymClass & { trainer: { name: string } | null };
type BookingRow = ClassBooking & {
  member: { firstName: string; lastName: string | null; memberCode: string };
};

const toClassDto = (c: ClassRow): ClassDto => ({
  id: c.id,
  name: c.name,
  description: c.description,
  trainerId: c.trainerId,
  trainerName: c.trainer?.name ?? null,
  capacity: c.capacity,
  daysOfWeek: c.daysOfWeek,
  startTime: c.startTime,
  durationMin: c.durationMin,
  isActive: c.isActive,
});

const toBookingDto = (b: BookingRow): ClassBookingDto => ({
  id: b.id,
  classId: b.classId,
  memberId: b.memberId,
  memberName: [b.member.firstName, b.member.lastName].filter(Boolean).join(' '),
  memberCode: b.member.memberCode,
  date: toDateOnly(b.date),
  status: b.status,
  createdAt: b.createdAt.toISOString(),
});

/**
 * Group classes on a weekly timetable, booked per day. Bookings for one class are serialised
 * by a row lock on the class, so two people can never take the last place at once.
 */
@Injectable()
export class ClassesService {
  constructor(
    private readonly db: TenantDbService,
    private readonly audit: AuditService,
  ) {}

  // shortcut: no paging; a gym runs a few dozen classes at most.
  async list(): Promise<ClassDto[]> {
    const rows = await this.db.client.gymClass.findMany({
      include: WITH_TRAINER,
      orderBy: [{ isActive: 'desc' }, { startTime: 'asc' }, { name: 'asc' }],
      take: 200,
    });
    return rows.map(toClassDto);
  }

  async create(input: ClassCreate): Promise<ClassDto> {
    if (input.trainerId) await assertActiveTrainer(this.db.client, input.trainerId);
    const created = await this.db.client.gymClass.create({
      data: { ...input, gymId: this.db.gymId },
      include: WITH_TRAINER,
    });
    await this.audit.record({
      action: 'create',
      entity: 'GymClass',
      entityId: created.id,
      after: created,
    });
    return toClassDto(created);
  }

  /** More places first go to the people already waiting, for every coming day. */
  async update(id: string, input: ClassUpdate): Promise<ClassDto> {
    const gymId = this.db.gymId;
    const before = await this.db.client.gymClass.findFirst({ where: { id } });
    if (!before) throw new NotFoundException('Class not found');
    if (input.trainerId && input.trainerId !== before.trainerId) {
      await assertActiveTrainer(this.db.client, input.trainerId);
    }
    const today = fromDateOnly(await this.db.today());
    const after = await this.db.transaction(async (tx) => {
      await lockClass(tx, id);
      const updated = await tx.gymClass.update({
        where: { id, gymId },
        data: input,
        include: WITH_TRAINER,
      });
      if (updated.capacity > before.capacity) {
        const days = await tx.classBooking.findMany({
          where: { gymId, classId: id, status: 'WAITLIST', date: { gte: today } },
          distinct: ['date'],
          select: { date: true },
        });
        for (const { date } of days)
          await promoteFromWaitlist(tx, gymId, id, date, updated.capacity);
      }
      await this.audit.record(
        { action: 'update', entity: 'GymClass', entityId: id, before, after: updated },
        tx,
      );
      return updated;
    });
    return toClassDto(after);
  }

  /** The sessions running on a date, with places taken. With `memberId`, also their booking. */
  async schedule(date: string | undefined, memberId?: string): Promise<ClassSessionDto[]> {
    const day = date ?? (await this.db.today());
    const classes = await this.db.client.gymClass.findMany({
      where: { isActive: true, daysOfWeek: { has: dayOfWeek(day) } },
      include: WITH_TRAINER,
      orderBy: [{ startTime: 'asc' }, { name: 'asc' }],
    });
    const where = {
      classId: { in: classes.map((c) => c.id) },
      date: fromDateOnly(day),
      status: { not: 'CANCELLED' as const },
    };
    const [counts, mine] = await Promise.all([
      this.db.client.classBooking.groupBy({
        by: ['classId', 'status'],
        where,
        _count: { _all: true },
      }),
      memberId ? this.db.client.classBooking.findMany({ where: { ...where, memberId } }) : [],
    ]);
    const count = (classId: string, status: string) =>
      counts.find((c) => c.classId === classId && c.status === status)?._count._all ?? 0;
    return classes.map((c) => {
      const my = mine.find((b) => b.classId === c.id);
      return {
        classId: c.id,
        name: c.name,
        trainerName: c.trainer?.name ?? null,
        date: day,
        startTime: c.startTime,
        durationMin: c.durationMin,
        capacity: c.capacity,
        booked: count(c.id, 'BOOKED'),
        waitlisted: count(c.id, 'WAITLIST'),
        ...(memberId && { myBooking: my ? { id: my.id, status: my.status } : null }),
      };
    });
  }

  /** Who is booked (then the waitlist, in order) for one day's session. */
  async roster(classId: string, date: string): Promise<ClassBookingDto[]> {
    const rows = await this.db.client.classBooking.findMany({
      where: { classId, date: fromDateOnly(date), status: { not: 'CANCELLED' } },
      include: WITH_MEMBER,
      orderBy: [{ status: 'asc' }, { updatedAt: 'asc' }],
    });
    return rows.map(toBookingDto);
  }

  /** Books a place, or a waitlist spot when the session is full. */
  async book(classId: string, memberId: string, date: string): Promise<ClassBookingDto> {
    const gymId = this.db.gymId;
    const today = await this.db.today();
    const now = timeIn(await this.db.timezone());
    if (date < today || date > addDays(today, BOOKING_WINDOW_DAYS)) {
      throw fieldError('date', `Book from today up to ${BOOKING_WINDOW_DAYS} days ahead`);
    }
    const day = fromDateOnly(date);

    const booking = await this.db.transaction(async (tx) => {
      await lockClass(tx, classId);
      const cls = await tx.gymClass.findFirst({ where: { id: classId, gymId } });
      if (!cls) throw new NotFoundException('Class not found');
      if (!cls.isActive || !cls.daysOfWeek.includes(dayOfWeek(date))) {
        throw fieldError('date', 'This class does not run that day');
      }
      if (date === today && cls.startTime <= now) {
        throw fieldError('date', 'This class has already started');
      }
      const member = await tx.member.findFirst({
        where: { id: memberId, gymId, deletedAt: null },
        select: { id: true },
      });
      if (!member) throw fieldError('memberId', 'Member not found');
      const running = await tx.membership.findFirst({
        where: {
          gymId,
          memberId,
          status: 'ACTIVE',
          plan: { kind: 'MEMBERSHIP' },
          startDate: { lte: day },
          endDate: { gte: day },
        },
        select: { id: true },
      });
      if (!running) throw new ConflictException('No running membership on that day');

      const existing = await tx.classBooking.findFirst({
        where: { gymId, classId, memberId, date: day },
      });
      if (existing && existing.status !== 'CANCELLED') {
        throw new ConflictException(
          existing.status === 'BOOKED' ? 'Already booked' : 'Already on the waitlist',
        );
      }
      const booked = await tx.classBooking.count({
        where: { gymId, classId, date: day, status: 'BOOKED' },
      });
      const status = booked < cls.capacity ? 'BOOKED' : 'WAITLIST';
      // Re-booking after a cancel reuses the row; updatedAt puts it at the back of the queue.
      const row = existing
        ? await tx.classBooking.update({
            where: { id: existing.id },
            data: { status },
            include: WITH_MEMBER,
          })
        : await tx.classBooking.create({
            data: { gymId, classId, memberId, date: day, status },
            include: WITH_MEMBER,
          });
      await this.audit.record(
        { action: 'book', entity: 'ClassBooking', entityId: row.id, after: row },
        tx,
      );
      return row;
    });
    return toBookingDto(booking);
  }

  /**
   * Cancels a booking before the class starts; the first on the waitlist takes the place.
   * `memberId` limits it to that member's own bookings (member app).
   */
  async cancel(id: string, memberId?: string): Promise<ClassBookingDto> {
    const gymId = this.db.gymId;
    const today = await this.db.today();
    const now = timeIn(await this.db.timezone());

    const booking = await this.db.transaction(async (tx) => {
      const found = await tx.classBooking.findFirst({
        where: { id, gymId, ...(memberId && { memberId }) },
        select: { classId: true },
      });
      if (!found) throw new NotFoundException('Booking not found');
      await lockClass(tx, found.classId);
      // Re-read after taking the lock: another request may have just changed it.
      const before = await tx.classBooking.findFirstOrThrow({
        where: { id, gymId },
        include: { ...WITH_MEMBER, class: { select: { startTime: true, capacity: true } } },
      });
      if (before.status === 'CANCELLED') return before;
      const date = toDateOnly(before.date);
      if (date < today || (date === today && before.class.startTime <= now)) {
        throw new ConflictException('This class has already started');
      }
      const cancelled = await tx.classBooking.update({
        where: { id },
        data: { status: 'CANCELLED' },
        include: WITH_MEMBER,
      });
      if (before.status === 'BOOKED') {
        await promoteFromWaitlist(tx, gymId, before.classId, before.date, before.class.capacity);
      }
      await this.audit.record(
        { action: 'cancel', entity: 'ClassBooking', entityId: id, before, after: cancelled },
        tx,
      );
      return cancelled;
    });
    return toBookingDto(booking);
  }
}

/** Row lock on the class (NO KEY UPDATE: inserted bookings take key-share locks on it). */
async function lockClass(tx: Prisma.TransactionClient, classId: string) {
  await tx.$executeRaw`SELECT 1 FROM "GymClass" WHERE "id" = ${classId} FOR NO KEY UPDATE`;
}

/** Fills the free places of one day's session from its waitlist, longest-waiting first. */
async function promoteFromWaitlist(
  tx: Prisma.TransactionClient,
  gymId: string,
  classId: string,
  date: Date,
  capacity: number,
) {
  const where = { gymId, classId, date };
  const booked = await tx.classBooking.count({ where: { ...where, status: 'BOOKED' } });
  if (booked >= capacity) return;
  const next = await tx.classBooking.findMany({
    where: { ...where, status: 'WAITLIST' },
    orderBy: { updatedAt: 'asc' },
    take: capacity - booked,
    select: { id: true },
  });
  if (next.length) {
    await tx.classBooking.updateMany({
      where: { gymId, id: { in: next.map((b) => b.id) } },
      data: { status: 'BOOKED' },
    });
  }
}
