import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { addDays, dayOfWeek, todayIn, type ClassDto, type PlanDto } from '@fitflow/shared';
import type { PrismaService } from '../src/prisma/prisma.service';
import {
  CapturingSender,
  addStaff,
  createGym,
  createTestApp,
  deleteGyms,
  login,
  otpLogin,
  randomMobile,
  type TestGym,
} from './helpers';

/** Phase 2, slice 2: group classes (booking, waitlist) and personal-training packages. */
describe('Classes and personal training', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let sender: CapturingSender;
  let gym: TestGym;
  let other: TestGym;
  let owner: string;
  let frontDesk: string;
  let otherOwner: string;
  let trainer: { id: string; phone: string; token: string };
  let monthly: PlanDto;
  let ptPlan: PlanDto;
  // Tomorrow, so "has the class started yet?" never depends on when the tests run.
  const tomorrow = addDays(todayIn('Asia/Kolkata'), 1);

  beforeAll(async () => {
    ({ app, prisma, otp: sender } = await createTestApp());
    gym = await createGym(prisma, 'classes');
    other = await createGym(prisma, 'classes-other');
    owner = (await login(app, gym.slug, gym.ownerEmail)).accessToken;
    frontDesk = (await login(app, gym.slug, await addStaff(prisma, gym, 'RECEPTIONIST')))
      .accessToken;
    otherOwner = (await login(app, other.slug, other.ownerEmail)).accessToken;
    const phone = randomMobile();
    const t = await as(owner)
      .post('/v1/staff', { name: 'Coach Meera', roleKey: 'TRAINER', phone })
      .expect(201);
    trainer = {
      id: t.body.id,
      phone,
      token: (await otpLogin(app, sender, gym.slug, phone))!.accessToken,
    };
    monthly = (
      await as(owner)
        .post('/v1/plans', { name: 'Monthly', durationDays: 30, pricePaise: 100000 })
        .expect(201)
    ).body;
    ptPlan = (
      await as(owner)
        .post('/v1/plans', {
          name: 'PT 2 sessions',
          kind: 'PT',
          sessions: 2,
          durationDays: 30,
          pricePaise: 500000,
        })
        .expect(201)
    ).body;
  });

  afterAll(async () => {
    await deleteGyms(prisma, [gym, other]);
    await app.close();
  });

  function as(token: string) {
    const auth = { Authorization: `Bearer ${token}` };
    const http = () => request(app.getHttpServer());
    return {
      get: (url: string) => http().get(url).set(auth),
      post: (url: string, body: object = {}) => http().post(url).set(auth).send(body),
      patch: (url: string, body: object) => http().patch(url).set(auth).send(body),
      delete: (url: string) => http().delete(url).set(auth),
    };
  }

  async function member(withMembership = true) {
    const phone = randomMobile();
    const res = await as(frontDesk).post('/v1/members', { firstName: 'Kiran', phone }).expect(201);
    if (withMembership) {
      await as(frontDesk)
        .post('/v1/memberships', { memberId: res.body.id, planId: monthly.id })
        .expect(201);
    }
    return { id: res.body.id as string, code: res.body.memberCode as string, phone };
  }

  async function newClass(extra: object = {}): Promise<ClassDto> {
    return (
      await as(owner)
        .post('/v1/classes', {
          name: 'Zumba',
          capacity: 2,
          daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
          startTime: '07:00',
          durationMin: 60,
          trainerId: trainer.id,
          ...extra,
        })
        .expect(201)
    ).body;
  }

  describe('classes', () => {
    it('books up to capacity, then waitlists; a cancel promotes the first in line', async () => {
      const cls = await newClass();
      expect(cls.trainerName).toBe('Coach Meera');
      const [a, b, c] = [await member(), await member(), await member()];
      const book = (memberId: string) =>
        as(frontDesk).post(`/v1/classes/${cls.id}/bookings`, { memberId, date: tomorrow });

      const first = await book(a.id).expect(201);
      expect(first.body.status).toBe('BOOKED');
      expect((await book(b.id).expect(201)).body.status).toBe('BOOKED');
      expect((await book(c.id).expect(201)).body.status).toBe('WAITLIST');
      await book(a.id).expect(409);

      const day = (await as(trainer.token).get(`/v1/classes/schedule?date=${tomorrow}`).expect(200))
        .body;
      expect(day.find((s: { classId: string }) => s.classId === cls.id)).toMatchObject({
        booked: 2,
        waitlisted: 1,
      });

      await as(frontDesk).post(`/v1/class-bookings/${first.body.id}/cancel`).expect(200);
      const roster = (
        await as(trainer.token).get(`/v1/classes/${cls.id}/bookings?date=${tomorrow}`).expect(200)
      ).body;
      expect(
        roster.map((r: { memberId: string; status: string }) => [r.memberId, r.status]),
      ).toEqual([
        [b.id, 'BOOKED'],
        [c.id, 'BOOKED'],
      ]);
      // Re-booking after a cancel goes to the back of the queue.
      expect((await book(a.id).expect(201)).body.status).toBe('WAITLIST');
    });

    it('gives new places to the waitlist first when capacity goes up', async () => {
      const cls = await newClass({ name: 'Pilates', capacity: 1 });
      const [a, b, c, d] = [await member(), await member(), await member(), await member()];
      const book = (memberId: string) =>
        as(frontDesk).post(`/v1/classes/${cls.id}/bookings`, { memberId, date: tomorrow });
      for (const m of [a, b, c]) await book(m.id).expect(201);
      await as(owner).patch(`/v1/classes/${cls.id}`, { capacity: 3 }).expect(200);
      const roster = (
        await as(frontDesk).get(`/v1/classes/${cls.id}/bookings?date=${tomorrow}`).expect(200)
      ).body as { status: string }[];
      expect(roster.map((r) => r.status)).toEqual(['BOOKED', 'BOOKED', 'BOOKED']);
      expect((await book(d.id).expect(201)).body.status).toBe('WAITLIST');
    });

    it('never overfills a class when people book at the same moment', async () => {
      const cls = await newClass({ name: 'Boxing', capacity: 1 });
      const people = await Promise.all([member(), member(), member()]);
      const results = await Promise.all(
        people.map((m) =>
          as(frontDesk).post(`/v1/classes/${cls.id}/bookings`, { memberId: m.id, date: tomorrow }),
        ),
      );
      expect(results.map((r) => r.status)).toEqual([201, 201, 201]);
      expect(results.filter((r) => r.body.status === 'BOOKED')).toHaveLength(1);
    });

    it('refuses bookings without a membership, on days the class is off, or too far ahead', async () => {
      const tomorrowDow = dayOfWeek(tomorrow);
      const cls = await newClass({ name: 'Yoga', daysOfWeek: [(tomorrowDow + 1) % 7] });
      const m = await member();
      const book = (memberId: string, date: string) =>
        as(frontDesk).post(`/v1/classes/${cls.id}/bookings`, { memberId, date });
      await book(m.id, tomorrow).expect(400);
      await book(m.id, addDays(tomorrow, 1)).expect(201);
      await book(m.id, addDays(tomorrow, 14)).expect(400);
      const noPlan = await member(false);
      await book(noPlan.id, addDays(tomorrow, 1)).expect(409);
      await as(frontDesk).post(`/v1/classes/${cls.id}/bookings`, { date: tomorrow }).expect(400);
    });

    it('keeps timetables per gym and per permission', async () => {
      const cls = await newClass({ name: 'HIIT' });
      const m = await member();
      const booking = (
        await as(frontDesk)
          .post(`/v1/classes/${cls.id}/bookings`, { memberId: m.id, date: tomorrow })
          .expect(201)
      ).body;
      // Another gym: no class, no roster, no cancelling.
      await as(otherOwner)
        .post(`/v1/classes/${cls.id}/bookings`, { memberId: m.id, date: tomorrow })
        .expect(404);
      expect(
        (await as(otherOwner).get(`/v1/classes/${cls.id}/bookings?date=${tomorrow}`)).body,
      ).toEqual([]);
      await as(otherOwner).post(`/v1/class-bookings/${booking.id}/cancel`).expect(404);
      const theirTrainer = (
        await as(otherOwner)
          .post('/v1/staff', { name: 'T', roleKey: 'TRAINER', phone: randomMobile() })
          .expect(201)
      ).body;
      await as(owner).patch(`/v1/classes/${cls.id}`, { trainerId: theirTrainer.id }).expect(400);
      // Trainers see classes but don't change the timetable.
      await as(trainer.token).post('/v1/classes', { name: 'x' }).expect(403);
      await as(trainer.token).get('/v1/classes').expect(200);
    });

    it('lets members book and cancel only for themselves in the app', async () => {
      const cls = await newClass({ name: 'Spin', capacity: 1 });
      const [m, someone] = [await member(), await member()];
      const theirs = (
        await as(frontDesk)
          .post(`/v1/classes/${cls.id}/bookings`, { memberId: someone.id, date: tomorrow })
          .expect(201)
      ).body;
      const app_ = (await otpLogin(app, sender, gym.slug, m.phone))!.accessToken;

      const before = (await as(app_).get(`/v1/me/classes?date=${tomorrow}`).expect(200)).body;
      expect(before.find((s: { classId: string }) => s.classId === cls.id).myBooking).toBeNull();
      // memberId in the body is ignored: the member always books themselves.
      const mine = await as(app_)
        .post(`/v1/me/classes/${cls.id}/book`, { date: tomorrow, memberId: someone.id })
        .expect(201);
      expect(mine.body).toMatchObject({ memberId: m.id, status: 'WAITLIST' });
      await as(app_).post(`/v1/me/class-bookings/${theirs.id}/cancel`).expect(404);
      await as(app_).post(`/v1/me/class-bookings/${mine.body.id}/cancel`).expect(200);
      await as(app_).get('/v1/classes').expect(403);
    });
  });

  describe('personal training', () => {
    it('validates PT plans', async () => {
      await as(owner)
        .post('/v1/plans', { name: 'PT x', kind: 'PT', durationDays: 30, pricePaise: 1 })
        .expect(400);
      const gymPlan = await as(owner)
        .post('/v1/plans', { name: 'Quarterly', durationDays: 90, pricePaise: 1, sessions: 5 })
        .expect(201);
      expect(gymPlan.body).toMatchObject({ kind: 'MEMBERSHIP', sessions: null });
      expect(ptPlan).toMatchObject({ kind: 'PT', sessions: 2 });
      await as(owner).patch(`/v1/plans/${ptPlan.id}`, { sessions: null }).expect(400);
      await as(owner).patch(`/v1/plans/${gymPlan.body.id}`, { sessions: 3 }).expect(400);
    });

    it('sells a PT package next to the membership and uses up its sessions', async () => {
      const m = await member();
      await as(frontDesk)
        .post('/v1/memberships', { memberId: m.id, planId: ptPlan.id })
        .expect(400); // needs a trainer
      await as(frontDesk)
        .post('/v1/memberships', { memberId: m.id, planId: monthly.id, trainerId: trainer.id })
        .expect(400); // only PT packages have one
      const pt = (
        await as(frontDesk)
          .post('/v1/memberships', { memberId: m.id, planId: ptPlan.id, trainerId: trainer.id })
          .expect(201)
      ).body;
      expect(pt).toMatchObject({
        planKind: 'PT',
        trainerName: 'Coach Meera',
        sessions: 2,
        sessionsUsed: 0,
        displayStatus: 'ACTIVE',
      });
      expect(pt.invoice.totalPaise).toBe(500000);

      // The gym membership still decides entry and the members list.
      const list = (await as(frontDesk).get(`/v1/members?search=${m.code}`).expect(200)).body;
      expect(list.items[0].currentMembership.planName).toBe('Monthly');

      const log = (body: object = {}) =>
        as(trainer.token).post(`/v1/memberships/${pt.id}/sessions`, body);
      await log({ date: addDays(tomorrow, 1) }).expect(400);
      expect((await log({ notes: 'Legs' }).expect(201)).body.sessionsUsed).toBe(1);
      expect((await log().expect(201)).body.sessionsUsed).toBe(2);
      await log().expect(409);
      await as(frontDesk).post(`/v1/memberships/${pt.id}/sessions`, {}).expect(403);

      const sessions = (
        await as(trainer.token).get(`/v1/memberships/${pt.id}/sessions`).expect(200)
      ).body;
      expect(sessions).toHaveLength(2);
      const undone = await as(trainer.token)
        .delete(`/v1/memberships/sessions/${sessions[0].id}`)
        .expect(200);
      expect(undone.body.sessionsUsed).toBe(1);
      await as(otherOwner).delete(`/v1/memberships/sessions/${sessions[1].id}`).expect(404);

      const clients = (
        await as(trainer.token)
          .get(`/v1/memberships?trainerId=${trainer.id}&status=running`)
          .expect(200)
      ).body;
      expect(clients.items.map((x: { id: string }) => x.id)).toContain(pt.id);
      // Trainers can't see what the client paid.
      expect(clients.items[0].invoice).toBeNull();

      const home = (
        await as((await otpLogin(app, sender, gym.slug, m.phone))!.accessToken)
          .get('/v1/me/home')
          .expect(200)
      ).body;
      expect(home.membership.planName).toBe('Monthly');
      expect(home.ptPackages).toMatchObject([{ id: pt.id, sessionsUsed: 1, sessions: 2 }]);
    });

    it('never logs more sessions than the package has, even at the same moment', async () => {
      const m = await member();
      const pt = (
        await as(frontDesk)
          .post('/v1/memberships', { memberId: m.id, planId: ptPlan.id, trainerId: trainer.id })
          .expect(201)
      ).body;
      const results = await Promise.all(
        [1, 2, 3].map(() => as(trainer.token).post(`/v1/memberships/${pt.id}/sessions`, {})),
      );
      expect(results.map((r) => r.status).sort()).toEqual([201, 201, 409]);
    });

    it('invoices PT as sessions, and unfreezing it leaves the gym renewal alone', async () => {
      const today = todayIn('Asia/Kolkata');
      const m = await member();
      const renewal = (
        await as(frontDesk)
          .post('/v1/memberships', { memberId: m.id, planId: monthly.id })
          .expect(201)
      ).body;
      const pt = (
        await as(frontDesk)
          .post('/v1/memberships', {
            memberId: m.id,
            planId: ptPlan.id,
            trainerId: trainer.id,
            startDate: addDays(today, -10),
          })
          .expect(201)
      ).body;
      const invoice = (await as(owner).get(`/v1/invoices/${pt.invoice.id}`).expect(200)).body;
      expect(invoice.lines[0].description).toBe(
        'PT 2 sessions: 2 personal-training sessions (30 days)',
      );

      await as(frontDesk)
        .post(`/v1/memberships/${pt.id}/freeze`, { fromDate: addDays(today, -5) })
        .expect(200);
      const resumed = (await as(frontDesk).post(`/v1/memberships/${pt.id}/unfreeze`).expect(200))
        .body;
      expect(resumed.endDate).toBe(addDays(pt.endDate, 5));
      const after = (await as(frontDesk).get(`/v1/memberships/${renewal.id}`).expect(200)).body;
      expect([after.startDate, after.endDate]).toEqual([renewal.startDate, renewal.endDate]);
    });

    it('does not let a PT package alone open the door', async () => {
      const m = await member(false);
      await as(frontDesk)
        .post('/v1/memberships', { memberId: m.id, planId: ptPlan.id, trainerId: trainer.id })
        .expect(201);
      const res = await as(frontDesk).post('/v1/attendance', { code: m.code }).expect(409);
      expect(res.body.message).toContain('No membership');
    });
  });
});
