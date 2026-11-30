import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { addDays, todayIn, type MembershipDto, type PlanDto } from '@fitflow/shared';
import type { PrismaService } from '../src/prisma/prisma.service';
import {
  addStaff,
  createGym,
  createTestApp,
  deleteGyms,
  login,
  randomMobile,
  type TestGym,
} from './helpers';

/** Phase 1 slice 1: gym settings, branches, plans and memberships. */
describe('Front desk: settings, plans, memberships', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let gym: TestGym;
  let other: TestGym;
  let owner: string;
  let frontDesk: string;
  let trainer: string;
  let otherOwner: string;
  const today = todayIn('Asia/Kolkata');

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    gym = await createGym(prisma, 'fd');
    other = await createGym(prisma, 'fd-other');
    owner = (await login(app, gym.slug, gym.ownerEmail)).accessToken;
    frontDesk = (await login(app, gym.slug, await addStaff(prisma, gym, 'RECEPTIONIST')))
      .accessToken;
    trainer = (await login(app, gym.slug, await addStaff(prisma, gym, 'TRAINER'))).accessToken;
    otherOwner = (await login(app, other.slug, other.ownerEmail)).accessToken;
  });

  afterAll(async () => {
    await deleteGyms(prisma, [gym, other]);
    await app.close();
  });

  const as = (token: string) => ({
    get: (url: string) =>
      request(app.getHttpServer()).get(url).set('Authorization', `Bearer ${token}`),
    post: (url: string, body: object = {}) =>
      request(app.getHttpServer()).post(url).set('Authorization', `Bearer ${token}`).send(body),
    patch: (url: string, body: object) =>
      request(app.getHttpServer()).patch(url).set('Authorization', `Bearer ${token}`).send(body),
  });

  async function newMember(token = frontDesk) {
    const res = await as(token)
      .post('/v1/members', { firstName: 'Fd', phone: randomMobile() })
      .expect(201);
    return res.body.id as string;
  }

  async function newPlan(body: object = {}, token = owner): Promise<PlanDto> {
    const res = await as(token)
      .post('/v1/plans', {
        name: `Plan ${Math.random().toString(36).slice(2, 8)}`,
        durationDays: 30,
        pricePaise: 150000,
        joiningFeePaise: 50000,
        ...body,
      })
      .expect(201);
    return res.body as PlanDto;
  }

  describe('gym settings and branches', () => {
    it('lets the owner update settings and validates GSTIN against the state', async () => {
      const res = await as(owner)
        .patch('/v1/gym', { name: 'Iron Den', gstStateCode: '27', gstin: '27ABCDE1234F1Z5' })
        .expect(200);
      expect(res.body).toMatchObject({ name: 'Iron Den', gstin: '27ABCDE1234F1Z5' });

      await as(owner)
        .patch('/v1/gym', { gstStateCode: '29', gstin: '27ABCDE1234F1Z5' })
        .expect(400);
      // Sending only one of the two is checked against the stored other one.
      const gstinOnly = await as(owner).patch('/v1/gym', { gstin: '29ABCDE1234F1Z5' }).expect(400);
      expect(gstinOnly.body.issues[0].path).toBe('gstin');
      await as(owner).patch('/v1/gym', { gstStateCode: '29' }).expect(400);
      // Blank clears an optional field.
      const cleared = await as(owner).patch('/v1/gym', { gstin: '' }).expect(200);
      expect(cleared.body.gstin).toBeNull();
    });

    it('lets staff read but not change settings', async () => {
      await as(frontDesk).get('/v1/gym').expect(200);
      await as(frontDesk).patch('/v1/gym', { name: 'Hacked' }).expect(403);
      await as(frontDesk).post('/v1/branches', { name: 'Nope' }).expect(403);
    });

    it('manages branches', async () => {
      const created = await as(owner)
        .post('/v1/branches', { name: 'Baner', city: 'Pune' })
        .expect(201);
      await as(owner).post('/v1/branches', { name: 'Baner' }).expect(409);
      await as(owner).patch(`/v1/branches/${created.body.id}`, { isActive: false }).expect(200);
      const list = await as(frontDesk).get('/v1/branches').expect(200);
      expect(list.body.map((b: { name: string }) => b.name)).toEqual(['Main', 'Baner']);
    });

    it('keeps each gym to its own settings and branches', async () => {
      const mine = await as(otherOwner).get('/v1/gym').expect(200);
      expect(mine.body.id).toBe(other.id);
      const branches = await as(owner).get('/v1/branches').expect(200);
      await as(otherOwner).patch(`/v1/branches/${branches.body[0].id}`, { name: 'X' }).expect(404);
    });
  });

  describe('plans', () => {
    it('creates plans with GST defaults; only plans.write may create', async () => {
      const plan = await newPlan();
      expect(plan).toMatchObject({ taxRateBps: 1800, sacCode: '999723', isActive: true });
      await as(frontDesk)
        .post('/v1/plans', { name: 'Desk plan', durationDays: 30, pricePaise: 100 })
        .expect(403);
      await as(owner)
        .post('/v1/plans', { name: plan.name, durationDays: 30, pricePaise: 100 })
        .expect(409);
    });

    it('clears a description and hides deactivated plans from the default list', async () => {
      const plan = await newPlan({ description: 'Morning batch' });
      const edited = await as(owner)
        .patch(`/v1/plans/${plan.id}`, { description: '', isActive: false })
        .expect(200);
      expect(edited.body.description).toBeNull();

      const active = await as(frontDesk).get('/v1/plans').expect(200);
      expect(active.body.some((p: PlanDto) => p.id === plan.id)).toBe(false);
      const all = await as(frontDesk).get('/v1/plans?includeInactive=true').expect(200);
      expect(all.body.some((p: PlanDto) => p.id === plan.id)).toBe(true);
    });

    it('hides plans from other gyms', async () => {
      const plan = await newPlan();
      await as(otherOwner).get(`/v1/plans/${plan.id}`).expect(404);
      await as(otherOwner).patch(`/v1/plans/${plan.id}`, { name: 'Stolen' }).expect(404);
    });
  });

  describe('memberships', () => {
    it('sells a plan, then renews it from the day after it ends', async () => {
      const plan = await newPlan();
      const memberId = await newMember();

      const first = await as(frontDesk)
        .post('/v1/memberships', { memberId, planId: plan.id, discountPaise: 10000 })
        .expect(201);
      expect(first.body).toMatchObject({
        startDate: today,
        endDate: addDays(today, 29),
        displayStatus: 'ACTIVE',
        daysLeft: 30,
        pricePaise: 150000,
        discountPaise: 10000,
        joiningFeePaise: 50000,
      });

      const renewal = await as(frontDesk)
        .post('/v1/memberships', { memberId, planId: plan.id })
        .expect(201);
      expect(renewal.body).toMatchObject({
        startDate: addDays(today, 30),
        displayStatus: 'UPCOMING',
        joiningFeePaise: 0, // only on the first membership
      });

      const list = await as(frontDesk).get(`/v1/memberships?memberId=${memberId}`).expect(200);
      expect(list.body.total).toBe(2);

      // Two more terms paid ahead: the running one must still be found among four.
      await as(frontDesk).post('/v1/memberships', { memberId, planId: plan.id }).expect(201);
      await as(frontDesk).post('/v1/memberships', { memberId, planId: plan.id }).expect(201);

      // The members list shows the running one, not a renewal.
      const members = await as(frontDesk).get('/v1/members?pageSize=100').expect(200);
      const row = members.body.items.find((m: { id: string }) => m.id === memberId);
      expect(row.currentMembership).toMatchObject({ id: first.body.id, displayStatus: 'ACTIVE' });
    });

    it('rejects overlaps, oversized discounts and plans no longer sold', async () => {
      const plan = await newPlan();
      const memberId = await newMember();
      await as(frontDesk).post('/v1/memberships', { memberId, planId: plan.id }).expect(201);

      const overlap = await as(frontDesk)
        .post('/v1/memberships', { memberId, planId: plan.id, startDate: addDays(today, 5) })
        .expect(400);
      expect(overlap.body.issues[0].path).toBe('startDate');

      const discount = await as(frontDesk)
        .post('/v1/memberships', {
          memberId: await newMember(),
          planId: plan.id,
          discountPaise: 150001,
        })
        .expect(400);
      expect(discount.body.issues[0].path).toBe('discountPaise');

      const retired = await newPlan({ isActive: false });
      await as(frontDesk)
        .post('/v1/memberships', { memberId: await newMember(), planId: retired.id })
        .expect(400);
    });

    it('freezes and unfreezes, pushing the end date and later renewals out', async () => {
      const plan = await newPlan();
      const memberId = await newMember();
      const start = addDays(today, -10);
      const running = await as(frontDesk)
        .post('/v1/memberships', { memberId, planId: plan.id, startDate: start })
        .expect(201);
      const renewal = await as(frontDesk)
        .post('/v1/memberships', { memberId, planId: plan.id })
        .expect(201);
      expect(renewal.body.startDate).toBe(addDays(start, 30));

      await as(frontDesk)
        .post(`/v1/memberships/${running.body.id}/freeze`, { fromDate: addDays(today, 1) })
        .expect(400); // not in the future
      const frozen = await as(frontDesk)
        .post(`/v1/memberships/${running.body.id}/freeze`, { fromDate: addDays(today, -4) })
        .expect(200);
      expect(frozen.body).toMatchObject({
        displayStatus: 'FROZEN',
        frozenFrom: addDays(today, -4),
      });
      await as(frontDesk).post(`/v1/memberships/${running.body.id}/freeze`).expect(409);

      const resumed = await as(frontDesk)
        .post(`/v1/memberships/${running.body.id}/unfreeze`)
        .expect(200);
      expect(resumed.body).toMatchObject({
        displayStatus: 'ACTIVE',
        frozenDays: 4,
        frozenFrom: null,
        endDate: addDays(start, 29 + 4),
      });
      const movedRenewal = await as(frontDesk)
        .get(`/v1/memberships/${renewal.body.id}`)
        .expect(200);
      expect(movedRenewal.body.startDate).toBe(addDays(start, 30 + 4));

      // Those 4 days are already paid back: a new freeze may not reach into them.
      const overlap = await as(frontDesk)
        .post(`/v1/memberships/${running.body.id}/freeze`, { fromDate: addDays(today, -2) })
        .expect(400);
      expect(overlap.body.issues[0].path).toBe('fromDate');
      await as(frontDesk).post(`/v1/memberships/${running.body.id}/freeze`).expect(200);
    });

    it('lists a member with only a renewal sold ahead as upcoming', async () => {
      const plan = await newPlan();
      const memberId = await newMember();
      await as(frontDesk)
        .post('/v1/memberships', { memberId, planId: plan.id, startDate: addDays(today, 7) })
        .expect(201);
      const members = await as(frontDesk).get('/v1/members?pageSize=100').expect(200);
      const row = members.body.items.find((m: { id: string }) => m.id === memberId);
      expect(row.currentMembership).toMatchObject({
        displayStatus: 'UPCOMING',
        startDate: addDays(today, 7),
      });
    });

    it('cancels with a reason, once', async () => {
      const plan = await newPlan();
      const memberId = await newMember();
      const m = await as(frontDesk)
        .post('/v1/memberships', { memberId, planId: plan.id })
        .expect(201);
      await as(frontDesk).post(`/v1/memberships/${m.body.id}/cancel`, {}).expect(400);
      // It has an unpaid invoice, so only an owner/manager may cancel (the invoice goes too).
      await as(frontDesk)
        .post(`/v1/memberships/${m.body.id}/cancel`, { reason: 'Moved city' })
        .expect(403);
      const cancelled = await as(owner)
        .post(`/v1/memberships/${m.body.id}/cancel`, { reason: 'Moved city' })
        .expect(200);
      expect(cancelled.body).toMatchObject({
        displayStatus: 'CANCELLED',
        cancelReason: 'Moved city',
      });
      await as(owner).post(`/v1/memberships/${m.body.id}/cancel`, { reason: 'Again' }).expect(409);

      // A cancelled membership no longer blocks those dates.
      await as(frontDesk).post('/v1/memberships', { memberId, planId: plan.id }).expect(201);
    });

    it('lets trainers read but not sell memberships', async () => {
      const plan = await newPlan();
      const memberId = await newMember();
      await as(trainer).get(`/v1/memberships?memberId=${memberId}`).expect(200);
      await as(trainer).post('/v1/memberships', { memberId, planId: plan.id }).expect(403);
    });

    it('never mixes gyms: foreign plans, members and memberships are invisible', async () => {
      const plan = await newPlan();
      const memberId = await newMember();
      const m: MembershipDto = (
        await as(frontDesk).post('/v1/memberships', { memberId, planId: plan.id }).expect(201)
      ).body;

      await as(otherOwner).get(`/v1/memberships/${m.id}`).expect(404);
      await as(otherOwner).post(`/v1/memberships/${m.id}/cancel`, { reason: 'x' }).expect(404);
      const listed = await as(otherOwner).get(`/v1/memberships?memberId=${memberId}`).expect(200);
      expect(listed.body.total).toBe(0);

      // Gym B selling gym A's plan to its own member, or its plan to gym A's member.
      const otherMember = await newMember(otherOwner);
      const otherPlan = await newPlan({}, otherOwner);
      const foreignPlan = await as(otherOwner)
        .post('/v1/memberships', { memberId: otherMember, planId: plan.id })
        .expect(400);
      expect(foreignPlan.body.issues[0].path).toBe('planId');
      const foreignMember = await as(otherOwner)
        .post('/v1/memberships', { memberId, planId: otherPlan.id })
        .expect(400);
      expect(foreignMember.body.issues[0].path).toBe('memberId');
    });
  });
});
