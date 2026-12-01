import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { asSystem } from '@fitflow/db';
import { addDays, fromDateOnly, todayIn, type PlanDto } from '@fitflow/shared';
import { DailyJobsService } from '../src/jobs/daily-jobs.service';
import type { PrismaService } from '../src/prisma/prisma.service';
import {
  CapturingSender,
  addStaff,
  createGym,
  createTestApp,
  deleteGyms,
  login,
  randomMobile,
  type TestGym,
} from './helpers';

/** Phase 1, rest: attendance, enquiries, member import, reports and the daily job. */
describe('Front desk operations', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let sender: CapturingSender;
  let gym: TestGym;
  let other: TestGym;
  let owner: string;
  let frontDesk: string;
  let trainer: string;
  let otherOwner: string;
  let plan: PlanDto;
  const today = todayIn('Asia/Kolkata');

  beforeAll(async () => {
    ({ app, prisma, otp: sender } = await createTestApp());
    gym = await createGym(prisma, 'ops');
    other = await createGym(prisma, 'ops-other');
    owner = (await login(app, gym.slug, gym.ownerEmail)).accessToken;
    frontDesk = (await login(app, gym.slug, await addStaff(prisma, gym, 'RECEPTIONIST')))
      .accessToken;
    trainer = (await login(app, gym.slug, await addStaff(prisma, gym, 'TRAINER'))).accessToken;
    otherOwner = (await login(app, other.slug, other.ownerEmail)).accessToken;
    plan = (
      await as(owner)
        .post('/v1/plans', { name: 'Monthly', durationDays: 30, pricePaise: 150000 })
        .expect(201)
    ).body;
  });

  afterAll(async () => {
    await deleteGyms(prisma, [gym, other]);
    await app.close();
  });

  function as(token: string) {
    const auth = { Authorization: `Bearer ${token}` };
    return {
      get: (url: string) => request(app.getHttpServer()).get(url).set(auth),
      post: (url: string, body: object = {}) =>
        request(app.getHttpServer()).post(url).set(auth).send(body),
      patch: (url: string, body: object) =>
        request(app.getHttpServer()).patch(url).set(auth).send(body),
    };
  }

  async function newMember(extra: object = {}) {
    const phone = randomMobile();
    const res = await as(frontDesk)
      .post('/v1/members', { firstName: 'Ops', phone, ...extra })
      .expect(201);
    return { id: res.body.id as string, code: res.body.memberCode as string, phone };
  }

  async function sell(memberId: string, startDate?: string) {
    return (
      await as(frontDesk)
        .post('/v1/memberships', { memberId, planId: plan.id, startDate })
        .expect(201)
    ).body;
  }

  describe('attendance', () => {
    it('checks in by member code (any case) or mobile; a double scan reuses the check-in', async () => {
      const m = await newMember();
      await sell(m.id);
      const first = await as(frontDesk)
        .post('/v1/attendance', { code: m.code.toLowerCase() })
        .expect(201);
      expect(first.body).toMatchObject({
        memberId: m.id,
        repeat: false,
        membership: { planName: 'Monthly', daysLeft: 30 },
        duePaise: 150000, // unpaid invoice (no GSTIN, so no GST): the desk sees the dues
      });
      const again = await as(frontDesk).post('/v1/attendance', { code: m.phone }).expect(201);
      expect(again.body).toMatchObject({ id: first.body.id, repeat: true });

      const list = await as(trainer).get(`/v1/attendance?memberId=${m.id}`).expect(200);
      expect(list.body.total).toBe(1);
    });

    it('refuses entry without a running membership, and explains why', async () => {
      const none = await newMember();
      const noneRes = await as(frontDesk).post('/v1/attendance', { code: none.code }).expect(409);
      expect(noneRes.body.message).toMatch(/No membership/);

      const lapsed = await newMember();
      await sell(lapsed.id, addDays(today, -40));
      const lapsedRes = await as(frontDesk)
        .post('/v1/attendance', { code: lapsed.code })
        .expect(409);
      expect(lapsedRes.body.message).toMatch(/expired/);

      const frozen = await newMember();
      const ms = await sell(frozen.id);
      await as(frontDesk).post(`/v1/memberships/${ms.id}/freeze`).expect(200);
      const frozenRes = await as(frontDesk)
        .post('/v1/attendance', { code: frozen.code })
        .expect(409);
      expect(frozenRes.body.message).toMatch(/frozen/);

      await as(frontDesk).post('/v1/attendance', { code: 'NOPE999' }).expect(404);
    });

    it('lets trainers see but not check in, and never matches another gym', async () => {
      const m = await newMember();
      await sell(m.id);
      await as(trainer).post('/v1/attendance', { code: m.code }).expect(403);
      // Member codes repeat across gyms, mobiles do not leak: gym B cannot find gym A's member.
      await as(otherOwner).post('/v1/attendance', { code: m.phone }).expect(404);
    });
  });

  describe('enquiries', () => {
    it('tracks follow-ups and converts an enquiry into a member once', async () => {
      const phone = randomMobile();
      const lead = (
        await as(frontDesk)
          .post('/v1/leads', { name: 'Riya Kapoor', phone, source: 'SOCIAL', followUpOn: today })
          .expect(201)
      ).body;
      expect(lead).toMatchObject({ status: 'NEW', source: 'SOCIAL', followUpOn: today });

      const due = await as(frontDesk).get('/v1/leads?view=due').expect(200);
      expect(due.body.items.map((l: { id: string }) => l.id)).toContain(lead.id);

      await as(frontDesk)
        .patch(`/v1/leads/${lead.id}`, { status: 'CONTACTED', followUpOn: addDays(today, 2) })
        .expect(200);
      const dueLater = await as(frontDesk).get('/v1/leads?view=due').expect(200);
      expect(dueLater.body.items.map((l: { id: string }) => l.id)).not.toContain(lead.id);

      const member = await as(frontDesk).post(`/v1/leads/${lead.id}/convert`).expect(200);
      expect(member.body).toMatchObject({
        firstName: 'Riya',
        lastName: 'Kapoor',
        phone: `+91${phone}`,
      });
      const won = await as(frontDesk).get(`/v1/leads/${lead.id}`).expect(200);
      expect(won.body).toMatchObject({ status: 'WON', memberId: member.body.id, followUpOn: null });
      await as(frontDesk).post(`/v1/leads/${lead.id}/convert`).expect(409);
    });

    it('sets "joined" only by converting, and never converts the same person twice', async () => {
      const lead = (
        await as(frontDesk)
          .post('/v1/leads', { name: 'Arjun Mehta', phone: randomMobile() })
          .expect(201)
      ).body;
      await as(frontDesk).patch(`/v1/leads/${lead.id}`, { status: 'WON' }).expect(400);
      await as(frontDesk).post(`/v1/leads/${lead.id}/convert`).expect(200);
      await as(frontDesk).patch(`/v1/leads/${lead.id}`, { status: 'NEW' }).expect(409);

      // An existing member who enquires again is pointed to their member record.
      const member = await newMember();
      const again = (
        await as(frontDesk)
          .post('/v1/leads', { name: 'Back Again', phone: member.phone })
          .expect(201)
      ).body;
      const dup = await as(frontDesk).post(`/v1/leads/${again.id}/convert`).expect(409);
      expect(dup.body.message).toBe(`Already a member (${member.code})`);

      // A name that does not fit the member rules is refused before anything is created.
      const long = (
        await as(frontDesk)
          .post('/v1/leads', {
            name: 'Sri Venkata Satya Naga Lakshmi Narasimha Rao Subrahmanyam Bhamidipati',
            phone: randomMobile(),
          })
          .expect(201)
      ).body;
      const tooLong = await as(frontDesk).post(`/v1/leads/${long.id}/convert`).expect(400);
      expect(tooLong.body.issues[0].path).toBe('lastName');
    });

    it('keeps enquiries to their gym and to roles with leads access', async () => {
      const lead = (
        await as(frontDesk).post('/v1/leads', { name: 'Kiran', phone: randomMobile() }).expect(201)
      ).body;
      await as(trainer).get('/v1/leads').expect(403);
      await as(otherOwner).get(`/v1/leads/${lead.id}`).expect(404);
      await as(otherOwner).post(`/v1/leads/${lead.id}/convert`).expect(404);
    });
  });

  describe('member import', () => {
    it('imports all rows with consecutive codes, or nothing when any row is bad', async () => {
      const ok = await as(frontDesk)
        .post('/v1/members/import', {
          rows: [
            { firstName: 'Imp', lastName: 'One', phone: randomMobile(), dateOfBirth: '1990-03-05' },
            { firstName: 'Imp', lastName: 'Two', phone: randomMobile(), tags: ['morning'] },
          ],
        })
        .expect(201);
      expect(ok.body.created).toBe(2);
      const [a, b] = (ok.body.codes as string[]).map((c) => Number(c.slice(1)));
      expect(b).toBe(a! + 1);

      const before = (await as(owner).get('/v1/members?pageSize=1').expect(200)).body.total;
      const bad = await as(frontDesk)
        .post('/v1/members/import', {
          rows: [
            { firstName: 'Fine', phone: randomMobile() },
            { firstName: 'Broken', phone: '12345' },
          ],
        })
        .expect(400);
      expect(bad.body.issues[0].path).toBe('rows.1.phone');
      expect((await as(owner).get('/v1/members?pageSize=1').expect(200)).body.total).toBe(before);
    });

    it('skips rows that are already members, so a file can be sent again', async () => {
      const existing = await newMember();
      const res = await as(frontDesk)
        .post('/v1/members/import', {
          rows: [
            { firstName: 'New', phone: randomMobile() },
            { firstName: 'Dup', phone: existing.phone },
          ],
        })
        .expect(201);
      expect(res.body.created).toBe(1);
      expect(res.body.skipped).toEqual([{ row: 1, memberCode: existing.code }]);
      await as(trainer).post('/v1/members/import', { rows: [] }).expect(403);

      // The same mobile twice in one request is refused.
      const phone = randomMobile();
      const twice = await as(frontDesk)
        .post('/v1/members/import', {
          rows: [
            { firstName: 'A', phone },
            { firstName: 'B', phone },
          ],
        })
        .expect(400);
      expect(twice.body.issues).toEqual([
        { path: 'rows.1.phone', message: 'Same mobile as row 2' },
      ]);
    });

    it('brings over current memberships without invoices, so members can check in at once', async () => {
      const row = (firstName: string, startDate: string, endDate: string, planId = plan.id) => ({
        firstName,
        phone: randomMobile(),
        membership: { planId, startDate, endDate },
      });
      const res = await as(frontDesk)
        .post('/v1/members/import', {
          rows: [
            row('Moved', addDays(today, -40), addDays(today, 50)),
            row('Lapsed', addDays(today, -400), addDays(today, -35)),
            { firstName: 'Plain', phone: randomMobile() },
          ],
        })
        .expect(201);
      const [moved, lapsed, plain] = res.body.codes as string[];
      await as(frontDesk).post('/v1/attendance', { code: moved }).expect(201);
      await as(frontDesk).post('/v1/attendance', { code: lapsed }).expect(409);
      await as(frontDesk).post('/v1/attendance', { code: plain }).expect(409);

      const memberId = (await as(owner).get(`/v1/members?search=${moved}`).expect(200)).body
        .items[0].id;
      const [membership] = (await as(owner).get(`/v1/memberships?memberId=${memberId}`).expect(200))
        .body.items;
      expect(membership).toMatchObject({
        startDate: addDays(today, -40),
        endDate: addDays(today, 50),
        displayStatus: 'ACTIVE',
        pricePaise: 0,
        invoice: null,
      });
      const lapsedId = (await as(owner).get(`/v1/members?search=${lapsed}`).expect(200)).body
        .items[0].id;
      const [old] = (await as(owner).get(`/v1/memberships?memberId=${lapsedId}`).expect(200)).body
        .items;
      expect(old.status).toBe('EXPIRED');

      // Only this gym's gym-access plans, and dates in order.
      const pt = (
        await as(owner)
          .post('/v1/plans', {
            name: 'PT import',
            kind: 'PT',
            sessions: 4,
            durationDays: 30,
            pricePaise: 1,
          })
          .expect(201)
      ).body;
      const otherPlan = (
        await as(otherOwner)
          .post('/v1/plans', { name: 'Theirs', durationDays: 30, pricePaise: 1 })
          .expect(201)
      ).body;
      const bad = await as(frontDesk)
        .post('/v1/members/import', {
          rows: [
            row('PT', today, addDays(today, 29), pt.id),
            row('Other', today, addDays(today, 29), otherPlan.id),
          ],
        })
        .expect(400);
      expect(bad.body.issues).toEqual([
        { path: 'rows.0.membership.planId', message: 'Plan not found' },
        { path: 'rows.1.membership.planId', message: 'Plan not found' },
      ]);
      const backwards = await as(frontDesk)
        .post('/v1/members/import', { rows: [row('Back', today, addDays(today, -1))] })
        .expect(400);
      expect(backwards.body.issues[0].path).toBe('rows.0.membership.endDate');
    });

    it('takes a full 500-row file with long rows (well over the default 100 KB body limit)', async () => {
      const base = 6_000_000_000 + Math.floor(Math.random() * 1e9);
      const rows = Array.from({ length: 500 }, (_, i) => ({
        firstName: 'Bulk',
        lastName: `Member ${i}`,
        phone: String(base + i),
        email: `bulk${i}.${base}@example.com`,
        address: 'Flat 12, Shanti Apartments, Near City Mall, Baner Road, Pune 411045',
        emergencyContactName: 'Family Contact',
        emergencyContactPhone: '9876543210',
        medicalNotes: 'Mild lower back pain; avoid heavy deadlifts for now.',
      }));
      expect(JSON.stringify({ rows }).length).toBeGreaterThan(150_000);
      const res = await as(owner).post('/v1/members/import', { rows }).expect(201);
      expect(res.body.created).toBe(500);
    });
  });

  describe('reports', () => {
    it('summarises the day for the owner and exports payments as CSV', async () => {
      const ending = await newMember({ firstName: 'Ending' });
      await sell(ending.id, addDays(today, -26)); // ends in 3 days, no renewal sold
      const paying = await newMember();
      const sale = (
        await as(frontDesk)
          .post('/v1/memberships', {
            memberId: paying.id,
            planId: plan.id,
            payment: { amountPaise: 50000, mode: 'UPI', reference: '=cmd' },
          })
          .expect(201)
      ).body;
      await as(frontDesk).post('/v1/attendance', { code: paying.code }).expect(201);

      const summary = (await as(owner).get('/v1/reports/summary').expect(200)).body;
      expect(summary.today).toBe(today);
      expect(summary.activeMembers).toBeGreaterThanOrEqual(2);
      expect(summary.checkInsToday).toBeGreaterThanOrEqual(1);
      expect(summary.collections.todayPaise).toBeGreaterThanOrEqual(50000);
      expect(summary.dues.count).toBeGreaterThanOrEqual(1);
      expect(summary.expiringSoon).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ memberId: ending.id, endDate: addDays(today, 3) }),
        ]),
      );
      await as(frontDesk).get('/v1/reports/summary').expect(403);

      const csv = await as(owner)
        .get(`/v1/reports/payments.csv?from=${today}&to=${today}`)
        .expect(200);
      expect(csv.headers['content-type']).toMatch(/text\/csv/);
      expect(csv.text.startsWith('\uFEFFDate,Invoice,Member,Mode,Reference,Amount (INR)')).toBe(
        true,
      );
      expect(csv.text).toContain(`${sale.invoice.number},Ops,UPI,'=cmd,500`); // formula defused
      await as(owner)
        .get(`/v1/reports/payments.csv?from=${today}&to=${addDays(today, -1)}`)
        .expect(400);
    });
  });

  describe('daily job', () => {
    it('expires memberships, queues renewal/dues/birthday reminders once, only in the daytime', async () => {
      const jobs = app.get(DailyJobsService);
      const db = asSystem(prisma);
      const job = await createGym(prisma, 'ops-job');
      const jobOwner = (await login(app, job.slug, job.ownerEmail)).accessToken;
      const jobPlan = (
        await as(jobOwner)
          .post('/v1/plans', { name: 'Month', durationDays: 30, pricePaise: 100000 })
          .expect(201)
      ).body;
      const member = async (extra: object = {}) =>
        (
          await as(jobOwner)
            .post('/v1/members', { firstName: 'Job', phone: randomMobile(), ...extra })
            .expect(201)
        ).body;
      const sellJob = async (memberId: string, startDate: string) =>
        (
          await as(jobOwner)
            .post('/v1/memberships', { memberId, planId: jobPlan.id, startDate })
            .expect(201)
        ).body;

      const renew = await member(); // ends in 7 days, nothing sold after: reminded
      await sellJob(renew.id, addDays(today, 7 - 29));
      const renewed = await member(); // same, but renewal already sold: not reminded
      await sellJob(renewed.id, addDays(today, 7 - 29));
      await sellJob(renewed.id, addDays(today, 8));
      const owes = await member(); // invoice 3 days old and unpaid: dues reminder
      const owesSale = await sellJob(owes.id, addDays(today, -3));
      await db.invoice.update({
        where: { id: owesSale.invoice.id },
        data: { issueDate: fromDateOnly(addDays(today, -3)) },
      });
      const birthday = await member({ dateOfBirth: `1992-${today.slice(5)}` }); // 1992: leap year
      const lapsed = await member(); // ended yesterday but still stored ACTIVE
      const lapsedSale = await sellJob(lapsed.id, addDays(today, -30));

      const reminders = () =>
        db.reminder.findMany({ where: { gymId: job.id }, select: { memberId: true, kind: true } });

      // 3 am gym time: memberships expire, but no messages go out at night.
      await jobs.run(new Date(`${today}T03:00:00+05:30`));
      const stored = await db.membership.findUniqueOrThrow({ where: { id: lapsedSale.id } });
      expect(stored.status).toBe('EXPIRED');
      expect(await reminders()).toEqual([]);

      // Noon: reminders are queued and sent.
      await jobs.run(new Date(`${today}T12:00:00+05:30`));
      const queued = await reminders();
      expect(queued).toEqual(
        expect.arrayContaining([
          { memberId: renew.id, kind: 'RENEWAL' },
          { memberId: owes.id, kind: 'DUES' },
          { memberId: birthday.id, kind: 'BIRTHDAY' },
        ]),
      );
      expect(queued.some((r) => r.memberId === renewed.id)).toBe(false);
      expect(sender.sent.some((s) => s.phone === owes.phone && /₹1,000 is due/.test(s.text))).toBe(
        true,
      );

      // Running again the same day sends nothing new.
      const sentBefore = sender.sent.length;
      await jobs.run(new Date(`${today}T13:00:00+05:30`));
      expect(await reminders()).toHaveLength(queued.length);
      expect(
        sender.sent.filter((s) => [renew.phone, owes.phone, birthday.phone].includes(s.phone))
          .length,
      ).toBe(
        sender.sent
          .slice(0, sentBefore)
          .filter((s) => [renew.phone, owes.phone, birthday.phone].includes(s.phone)).length,
      );
      await deleteGyms(prisma, [job]);
    });
  });
});
