import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { asSystem, provisionGym, type PrismaClient } from '@fitflow/db';
import type { LoginResponse, SystemRoleKey } from '@fitflow/shared';
import { configureApp } from '../src/app.factory';
import { AppModule } from '../src/app.module';
import { MessageSender } from '../src/notifications/message-sender';
import { PrismaService } from '../src/prisma/prisma.service';

export const PASSWORD = 'Test@12345';

/** Captures messages instead of sending them; `codes` holds the last login code per phone. */
export class CapturingSender extends MessageSender {
  readonly codes = new Map<string, string>();
  readonly sent: { phone: string; text: string }[] = [];
  async send(phone: string, text: string) {
    this.sent.push({ phone, text });
    const code = /^(\d{6}) is your FitFlow login code/.exec(text)?.[1];
    if (code) this.codes.set(phone, code);
  }
}

export async function createTestApp() {
  const otp = new CapturingSender();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(MessageSender)
    .useValue(otp)
    .compile();
  const app = configureApp(moduleRef.createNestApplication({ logger: ['error'] }));
  await app.init();
  return { app, prisma: app.get(PrismaService), otp };
}

export interface TestGym {
  id: string;
  slug: string;
  ownerEmail: string;
}

export async function createGym(prisma: PrismaClient, label: string): Promise<TestGym> {
  const slug = `t-${label}-${randomUUID().slice(0, 8)}`;
  const { gym } = await provisionGym(prisma, {
    slug,
    name: `Test gym ${label}`,
    owner: {
      name: 'Owner',
      email: `owner@${slug}.test`,
      passwordHash: await bcrypt.hash(PASSWORD, 4),
    },
  });
  return { id: gym.id, slug, ownerEmail: `owner@${slug}.test` };
}

export async function addStaff(prisma: PrismaClient, gym: TestGym, roleKey: SystemRoleKey) {
  const db = asSystem(prisma);
  const role = await db.role.findUniqueOrThrow({
    where: { gymId_key: { gymId: gym.id, key: roleKey } },
  });
  const email = `${roleKey.toLowerCase()}@${gym.slug}.test`;
  await db.user.create({
    data: {
      gymId: gym.id,
      roleId: role.id,
      name: roleKey,
      email,
      passwordHash: await bcrypt.hash(PASSWORD, 4),
    },
  });
  return email;
}

export async function login(
  app: INestApplication,
  gymSlug: string,
  email: string,
): Promise<LoginResponse> {
  const res = await request(app.getHttpServer())
    .post('/v1/auth/login')
    .send({ gymSlug, email, password: PASSWORD })
    .expect(200);
  return res.body as LoginResponse;
}

export async function deleteGyms(prisma: PrismaClient, gyms: TestGym[]) {
  await asSystem(prisma).gym.deleteMany({ where: { id: { in: gyms.map((g) => g.id) } } });
}

/** Random valid Indian mobile, so parallel/re-run tests never collide. */
export function randomMobile(): string {
  return `9${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;
}

/** Logs in through the app's OTP flow; null if no code was sent or it was refused. */
export async function otpLogin(
  app: INestApplication,
  sender: CapturingSender,
  gymSlug: string,
  phone: string,
): Promise<LoginResponse | null> {
  const http = () => request(app.getHttpServer());
  await http().post('/v1/auth/otp/request').send({ gymSlug, phone }).expect(202);
  const code = sender.codes.get(`+91${phone}`);
  if (!code) return null;
  const res = await http().post('/v1/auth/otp/verify').send({ gymSlug, phone, code });
  return res.status === 200 ? (res.body as LoginResponse) : null;
}
