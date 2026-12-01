import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import {
  STARTER_EXERCISES,
  type ExerciseDto,
  type PlanDto,
  type ProgramDto,
} from '@fitflow/shared';
import type { PrismaService } from '../src/prisma/prisma.service';
import {
  CapturingSender,
  PASSWORD,
  addStaff,
  createGym,
  createTestApp,
  deleteGyms,
  login,
  randomMobile,
  type TestGym,
} from './helpers';

/** Phase 2, slice 1: staff logins, exercise library, workout/diet plans, progress, member app. */
describe('Training and the member app', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let sender: CapturingSender;
  let gym: TestGym;
  let other: TestGym;
  let owner: string;
  let manager: string;
  let frontDesk: string;
  let otherOwner: string;
  let plan: PlanDto;
  let exercises: ExerciseDto[];

  beforeAll(async () => {
    ({ app, prisma, otp: sender } = await createTestApp());
    gym = await createGym(prisma, 'train');
    other = await createGym(prisma, 'train-other');
    owner = (await login(app, gym.slug, gym.ownerEmail)).accessToken;
    manager = (await login(app, gym.slug, await addStaff(prisma, gym, 'MANAGER'))).accessToken;
    frontDesk = (await login(app, gym.slug, await addStaff(prisma, gym, 'RECEPTIONIST')))
      .accessToken;
    otherOwner = (await login(app, other.slug, other.ownerEmail)).accessToken;
    plan = (
      await as(owner)
        .post('/v1/plans', { name: 'Monthly', durationDays: 30, pricePaise: 100000 })
        .expect(201)
    ).body;
    await as(owner).post('/v1/exercises/starter').expect(200);
    exercises = (await as(owner).get('/v1/exercises?pageSize=100').expect(200)).body.items;
  });

  afterAll(async () => {
    await deleteGyms(prisma, [gym, other]);
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  function as(token: string) {
    const auth = { Authorization: `Bearer ${token}` };
    return {
      get: (url: string) => http().get(url).set(auth),
      post: (url: string, body: object = {}) => http().post(url).set(auth).send(body),
      patch: (url: string, body: object) => http().patch(url).set(auth).send(body),
      put: (url: string, body: object) => http().put(url).set(auth).send(body),
      delete: (url: string) => http().delete(url).set(auth),
    };
  }

  /** Logs in through the app's OTP flow and returns the tokens. */
  async function otpLogin(slug: string, phone: string) {
    await http().post('/v1/auth/otp/request').send({ gymSlug: slug, phone }).expect(202);
    const code = sender.codes.get(`+91${phone}`);
    if (!code) return null;
    const res = await http().post('/v1/auth/otp/verify').send({ gymSlug: slug, phone, code });
    return res.status === 200 ? (res.body as { accessToken: string; refreshToken: string }) : null;
  }

  async function newTrainer() {
    const phone = randomMobile();
    const res = await as(owner)
      .post('/v1/staff', { name: 'Coach Ravi', roleKey: 'TRAINER', phone })
      .expect(201);
    return { id: res.body.id as string, phone };
  }

  async function newMember(extra: object = {}) {
    const phone = randomMobile();
    const res = await as(frontDesk)
      .post('/v1/members', { firstName: 'Asha', lastName: 'Rao', phone, ...extra })
      .expect(201);
    return { id: res.body.id as string, code: res.body.memberCode as string, phone };
  }

  const workout = (exerciseId: string) => ({
    kind: 'WORKOUT',
    name: 'Beginner split',
    content: {
      days: [{ name: 'Day 1: Push', exercises: [{ exerciseId, sets: 3, reps: '10-12' }] }],
    },
  });

  describe('staff', () => {
    it('adds a trainer who logs in to the app by OTP; deactivating ends that', async () => {
      const t = await newTrainer();
      const tokens = await otpLogin(gym.slug, t.phone);
      expect(tokens).not.toBeNull();
      // The trainer role now coaches: training is allowed, staff admin is not.
      await as(tokens!.accessToken).get('/v1/exercises').expect(200);
      await as(tokens!.accessToken).get('/v1/staff').expect(403);

      await as(owner).patch(`/v1/staff/${t.id}`, { isActive: false }).expect(200);
      await http()
        .post('/v1/auth/refresh')
        .send({ refreshToken: tokens!.refreshToken })
        .expect(401);
      sender.codes.clear();
      expect(await otpLogin(gym.slug, t.phone)).toBeNull();
      const trainers = (await as(frontDesk).get('/v1/staff/trainers').expect(200)).body;
      expect(trainers.map((x: { id: string }) => x.id)).not.toContain(t.id);
    });

    it('adds a receptionist with email + password, and resets the password', async () => {
      const email = `desk2@${gym.slug}.test`;
      const res = await as(manager)
        .post('/v1/staff', { name: 'Desk Two', roleKey: 'RECEPTIONIST', email, password: PASSWORD })
        .expect(201);
      expect(res.body).not.toHaveProperty('passwordHash');
      await login(app, gym.slug, email);
      await as(manager).patch(`/v1/staff/${res.body.id}`, { password: 'NewPass@123' }).expect(200);
      await http()
        .post('/v1/auth/login')
        .send({ gymSlug: gym.slug, email, password: PASSWORD })
        .expect(401);
    });

    it('checks the login rules and who may change whom', async () => {
      // Trainers need a mobile; others an email + password.
      const bad = await as(owner).post('/v1/staff', { name: 'X', roleKey: 'TRAINER' }).expect(400);
      expect(JSON.stringify(bad.body)).toContain('phone');
      await as(owner)
        .post('/v1/staff', { name: 'X', roleKey: 'RECEPTIONIST', phone: randomMobile() })
        .expect(400);
      // No owners from this screen, and only the owner appoints managers.
      await as(owner)
        .post('/v1/staff', { name: 'X', roleKey: 'OWNER', email: 'x@y.test', password: PASSWORD })
        .expect(400);
      await as(manager)
        .post('/v1/staff', {
          name: 'X',
          roleKey: 'MANAGER',
          email: `m2@${gym.slug}.test`,
          password: PASSWORD,
        })
        .expect(403);
      // A mobile already used by a login is refused with a field error.
      const t = await newTrainer();
      const dup = await as(owner)
        .post('/v1/staff', { name: 'Y', roleKey: 'TRAINER', phone: t.phone })
        .expect(400);
      expect(JSON.stringify(dup.body)).toContain('already uses this mobile');

      const staff = (await as(owner).get('/v1/staff').expect(200)).body as {
        id: string;
        roleKey: string;
      }[];
      const ownerRow = staff.find((s) => s.roleKey === 'OWNER')!;
      const managerRow = staff.find((s) => s.roleKey === 'MANAGER')!;
      await as(owner).patch(`/v1/staff/${ownerRow.id}`, { isActive: false }).expect(403);
      await as(manager).patch(`/v1/staff/${managerRow.id}`, { isActive: false }).expect(403);
      await as(frontDesk).get('/v1/staff').expect(403);
      expect(staff.every((s) => s.roleKey !== 'MEMBER')).toBe(true);
    });
  });

  describe('trainer assignment', () => {
    it("assigns a trainer, lists the trainer's clients, and refuses another gym's trainer", async () => {
      const t = await newTrainer();
      const m = await newMember({ trainerId: t.id });
      const mine = (await as(frontDesk).get(`/v1/members?trainerId=${t.id}`).expect(200)).body;
      expect(mine.items.map((x: { id: string }) => x.id)).toEqual([m.id]);

      const theirs = (
        await as(otherOwner)
          .post('/v1/staff', { name: 'Other', roleKey: 'TRAINER', phone: randomMobile() })
          .expect(201)
      ).body;
      const res = await as(frontDesk)
        .patch(`/v1/members/${m.id}`, { trainerId: theirs.id })
        .expect(400);
      expect(JSON.stringify(res.body)).toContain('trainerId');
      // Clearing works (PATCH: blank = clear).
      const cleared = await as(frontDesk)
        .patch(`/v1/members/${m.id}`, { trainerId: '' })
        .expect(200);
      expect(cleared.body.trainerId).toBeNull();
    });
  });

  describe('exercise library', () => {
    it('adds the starter set once, then custom ones; front desk cannot', async () => {
      expect(exercises).toHaveLength(STARTER_EXERCISES.length);
      expect((await as(owner).post('/v1/exercises/starter').expect(200)).body).toEqual({
        added: 0,
      });
      const custom = await as(manager)
        .post('/v1/exercises', {
          name: 'Sled Push',
          muscleGroup: 'LEGS',
          videoUrl: 'https://example.com/sled',
        })
        .expect(201);
      await as(manager)
        .post('/v1/exercises', { name: 'Sled Push', muscleGroup: 'LEGS' })
        .expect(409);
      await as(manager)
        .post('/v1/exercises', {
          name: 'Bad link',
          muscleGroup: 'LEGS',
          videoUrl: 'javascript:alert(1)',
        })
        .expect(400);
      await as(manager).patch(`/v1/exercises/${custom.body.id}`, { isActive: false }).expect(200);
      const active = (await as(owner).get('/v1/exercises?search=sled').expect(200)).body;
      expect(active.total).toBe(0);
      await as(frontDesk).get('/v1/exercises').expect(403);
    });
  });

  describe('workout and diet plans', () => {
    it('keeps templates apart, and a new plan for a member replaces the old one', async () => {
      const template = await as(owner).post('/v1/programs', workout(exercises[0]!.id)).expect(201);
      expect(template.body.content.days[0].exercises[0].name).toBe(exercises[0]!.name);

      const m = await newMember();
      const first = await as(owner)
        .post('/v1/programs', { ...workout(exercises[1]!.id), memberId: m.id })
        .expect(201);
      const second = await as(owner)
        .post('/v1/programs', { ...workout(exercises[2]!.id), memberId: m.id, name: 'Month 2' })
        .expect(201);
      await as(owner)
        .post('/v1/programs', {
          kind: 'DIET',
          name: 'Veg 1800',
          memberId: m.id,
          content: { meals: [{ name: 'Breakfast', time: '8 am', items: 'Poha, 2 boiled eggs' }] },
        })
        .expect(201);

      const list = (await as(owner).get(`/v1/programs?memberId=${m.id}&kind=WORKOUT`)).body;
      expect(list.items.map((p: ProgramDto) => [p.id, p.isActive])).toEqual([
        [second.body.id, true],
        [first.body.id, false],
      ]);
      const templates = (await as(owner).get('/v1/programs?kind=WORKOUT').expect(200)).body;
      expect(templates.items.map((p: ProgramDto) => p.id)).toEqual([template.body.id]);

      // Kind cannot change on edit; content is validated by kind.
      await as(owner)
        .put(`/v1/programs/${template.body.id}`, {
          kind: 'DIET',
          name: 'x',
          content: { meals: [{ name: 'a', items: 'b' }] },
        })
        .expect(400);
      await as(owner)
        .put(`/v1/programs/${template.body.id}`, { ...workout(exercises[3]!.id), name: 'Renamed' })
        .expect(200);
      await as(owner).delete(`/v1/programs/${template.body.id}`).expect(204);
    });

    it("refuses another gym's exercises and members, and hides plans across gyms", async () => {
      const theirs = (
        await as(otherOwner)
          .post('/v1/exercises', { name: 'Theirs', muscleGroup: 'CORE' })
          .expect(201)
      ).body;
      const res = await as(owner).post('/v1/programs', workout(theirs.id)).expect(400);
      expect(JSON.stringify(res.body)).toContain('Unknown exercise');

      const m = await newMember();
      await as(otherOwner)
        .post('/v1/programs', { ...workout('x'), memberId: m.id })
        .expect(400);
      const mine = await as(owner).post('/v1/programs', workout(exercises[0]!.id)).expect(201);
      await as(otherOwner).get(`/v1/programs/${mine.body.id}`).expect(404);
      await as(otherOwner).delete(`/v1/programs/${mine.body.id}`).expect(404);
      await as(frontDesk).get('/v1/programs').expect(403);
    });
  });

  describe('progress', () => {
    it('records measurements; BMI uses the latest earlier height', async () => {
      const m = await newMember();
      await as(manager)
        .post(`/v1/members/${m.id}/measurements`, {
          date: '2026-10-01',
          weightKg: 80,
          heightCm: 175,
        })
        .expect(201);
      const later = await as(manager)
        .post(`/v1/members/${m.id}/measurements`, {
          date: '2026-11-01',
          weightKg: '76.46',
          waistCm: 88,
        })
        .expect(201);
      expect(later.body).toMatchObject({ weightKg: 76.5, heightCm: null, bmi: 25 });

      const list = (await as(manager).get(`/v1/members/${m.id}/measurements`).expect(200)).body;
      expect(list.map((x: { date: string }) => x.date)).toEqual(['2026-11-01', '2026-10-01']);

      await as(manager)
        .post(`/v1/members/${m.id}/measurements`, { date: '2999-01-01', weightKg: 70 })
        .expect(400);
      await as(manager).post(`/v1/members/${m.id}/measurements`, { notes: 'nothing' }).expect(400);
      await as(otherOwner).get(`/v1/members/${m.id}/measurements`).expect(404);
      await as(otherOwner).delete(`/v1/measurements/${later.body.id}`).expect(404);
      await as(frontDesk).get(`/v1/members/${m.id}/measurements`).expect(403);
      await as(manager).delete(`/v1/measurements/${later.body.id}`).expect(204);
    });
  });

  describe('member app', () => {
    it('shows the member their membership, trainer, plans and progress; staff get 403', async () => {
      const t = await newTrainer();
      const m = await newMember({ trainerId: t.id });
      await as(frontDesk).post('/v1/memberships', { memberId: m.id, planId: plan.id }).expect(201);
      await as(owner)
        .post('/v1/programs', { ...workout(exercises[0]!.id), memberId: m.id })
        .expect(201);
      await as(owner)
        .post(`/v1/members/${m.id}/measurements`, { weightKg: 70, heightCm: 170 })
        .expect(201);

      const tokens = await otpLogin(gym.slug, m.phone);
      const member = tokens!.accessToken;
      const home = (await as(member).get('/v1/me/home').expect(200)).body;
      expect(home).toMatchObject({
        member: { id: m.id, memberCode: m.code, fullName: 'Asha Rao' },
        membership: { planName: 'Monthly', displayStatus: 'ACTIVE', daysLeft: 30 },
        duePaise: 100000,
        trainerName: 'Coach Ravi',
        lastCheckInAt: null,
      });
      const plans = (await as(member).get('/v1/me/plans').expect(200)).body;
      expect(plans.workout.name).toBe('Beginner split');
      expect(plans.diet).toBeNull();
      expect((await as(member).get('/v1/me/progress').expect(200)).body[0].bmi).toBe(24.2);

      // Members hold no staff permissions.
      await as(member).get('/v1/members').expect(403);
      await as(member).get(`/v1/members/${m.id}/measurements`).expect(403);
      await as(owner).get('/v1/me/home').expect(403);
    });

    it('checks in with the app QR code; a forged or foreign code is refused', async () => {
      const m = await newMember();
      await as(frontDesk).post('/v1/memberships', { memberId: m.id, planId: plan.id }).expect(201);
      const member = (await otpLogin(gym.slug, m.phone))!.accessToken;
      const { code } = (await as(member).get('/v1/me/check-in-code').expect(200)).body;
      expect(code).toMatch(/^FF1\./);

      const ok = await as(frontDesk).post('/v1/attendance', { code }).expect(201);
      expect(ok.body.memberId).toBe(m.id);
      await as(frontDesk)
        .post('/v1/attendance', {
          code: code.replace(/.$/, (c: string) => (c === 'A' ? 'B' : 'A')),
        })
        .expect(400);
      // Signed for this member, but scanned at another gym: no such member there.
      await as(otherOwner).post('/v1/attendance', { code }).expect(404);
    });
  });
});
