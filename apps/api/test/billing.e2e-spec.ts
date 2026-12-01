import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import {
  addDays,
  financialYear,
  todayIn,
  type InvoiceDto,
  type MembershipDto,
  type PlanDto,
} from '@fitflow/shared';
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

/** Phase 1 slice 2: GST invoices issued with membership sales, payments, dues, cancellation. */
describe('Billing', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let gym: TestGym; // GST registered (Maharashtra)
  let small: TestGym; // no GSTIN: bill of supply
  let owner: string;
  let frontDesk: string;
  let trainer: string;
  let smallOwner: string;
  let plan: PlanDto;
  const today = todayIn('Asia/Kolkata');
  const fy = financialYear(today).slice(2); // "26-27"

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    gym = await createGym(prisma, 'bill');
    small = await createGym(prisma, 'bill-small');
    owner = (await login(app, gym.slug, gym.ownerEmail)).accessToken;
    frontDesk = (await login(app, gym.slug, await addStaff(prisma, gym, 'RECEPTIONIST')))
      .accessToken;
    trainer = (await login(app, gym.slug, await addStaff(prisma, gym, 'TRAINER'))).accessToken;
    smallOwner = (await login(app, small.slug, small.ownerEmail)).accessToken;

    await as(owner)
      .patch('/v1/gym', {
        legalName: 'Iron Den Fitness LLP',
        gstStateCode: '27',
        gstin: '27ABCDE1234F1Z5',
        city: 'Pune',
      })
      .expect(200);
    plan = await newPlan(owner);
  });

  afterAll(async () => {
    await deleteGyms(prisma, [gym, small]);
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

  async function newPlan(token: string): Promise<PlanDto> {
    return (
      await as(token)
        .post('/v1/plans', {
          name: `Monthly ${Math.random().toString(36).slice(2, 7)}`,
          durationDays: 30,
          pricePaise: 150000,
          joiningFeePaise: 50000,
        })
        .expect(201)
    ).body;
  }

  async function newMember(token = frontDesk): Promise<string> {
    return (
      await as(token).post('/v1/members', { firstName: 'Bill', phone: randomMobile() }).expect(201)
    ).body.id;
  }

  async function sell(body: object, token = frontDesk): Promise<MembershipDto> {
    return (await as(token).post('/v1/memberships', body).expect(201)).body;
  }

  async function invoiceOf(m: MembershipDto, token = frontDesk): Promise<InvoiceDto> {
    return (await as(token).get(`/v1/invoices/${m.invoice!.id}`).expect(200)).body;
  }

  it('issues a GST invoice with the sale: CGST + SGST per line, seller details frozen', async () => {
    const withAddress = await as(frontDesk)
      .post('/v1/members', {
        firstName: 'Bill',
        phone: randomMobile(),
        address: '12 MG Road, Pune',
      })
      .expect(201);
    const m = await sell({
      memberId: withAddress.body.id,
      planId: plan.id,
      discountPaise: 10000,
      payment: { amountPaise: 100000, mode: 'CASH' },
    });
    expect(m.invoice).toMatchObject({ number: `INV/${fy}/0001`, status: 'PARTLY_PAID' });

    const inv = await invoiceOf(m);
    expect(inv).toMatchObject({
      gstRegistered: true,
      seller: { name: 'Iron Den Fitness LLP', gstin: '27ABCDE1234F1Z5' },
      buyerAddress: '12 MG Road, Pune',
      placeOfSupply: '27',
      taxablePaise: 190000, // 1500 - 100 discount + 500 joining fee
      cgstPaise: 17100,
      sgstPaise: 17100,
      igstPaise: 0,
      totalPaise: 224200,
      paidPaise: 100000,
      duePaise: 124200,
    });
    expect(inv.lines.map((l) => l.description)).toEqual([
      expect.stringContaining(plan.name),
      'Joining fee',
    ]);
    expect(inv.payments).toEqual([
      expect.objectContaining({ amountPaise: 100000, mode: 'CASH', paidOn: today }),
    ]);

    // Renaming the gym later does not change an issued invoice.
    await as(owner).patch('/v1/gym', { legalName: 'Renamed LLP' }).expect(200);
    expect((await invoiceOf(m)).seller.name).toBe('Iron Den Fitness LLP');
    await as(owner).patch('/v1/gym', { legalName: 'Iron Den Fitness LLP' }).expect(200);
  });

  it('takes part payments up to the amount due, then marks the invoice paid', async () => {
    const m = await sell({ memberId: await newMember(), planId: plan.id });
    const id = m.invoice!.id;
    expect(m.invoice).toMatchObject({ status: 'UNPAID', totalPaise: 236000 });

    const over = await as(frontDesk)
      .post(`/v1/invoices/${id}/payments`, { amountPaise: 236001, mode: 'UPI' })
      .expect(400);
    expect(over.body.issues[0].path).toBe('amountPaise');
    await as(frontDesk)
      .post(`/v1/invoices/${id}/payments`, {
        amountPaise: 1000,
        mode: 'UPI',
        paidOn: addDays(today, 1),
      })
      .expect(400); // not in the future

    const part = await as(frontDesk)
      .post(`/v1/invoices/${id}/payments`, { amountPaise: 36000, mode: 'UPI', reference: 'UTR123' })
      .expect(200);
    expect(part.body).toMatchObject({ status: 'PARTLY_PAID', duePaise: 200000 });
    const full = await as(frontDesk)
      .post(`/v1/invoices/${id}/payments`, { amountPaise: 200000, mode: 'CARD' })
      .expect(200);
    expect(full.body).toMatchObject({ status: 'PAID', duePaise: 0 });
    await as(frontDesk)
      .post(`/v1/invoices/${id}/payments`, { amountPaise: 1, mode: 'CASH' })
      .expect(409);

    const dues = await as(frontDesk).get('/v1/invoices?status=DUE&pageSize=100').expect(200);
    expect(dues.body.items.some((i: { id: string }) => i.id === id)).toBe(false);
  });

  it('issues a bill of supply without GST when the gym has no GSTIN', async () => {
    const smallPlan = await newPlan(smallOwner);
    const m = await sell(
      { memberId: await newMember(smallOwner), planId: smallPlan.id },
      smallOwner,
    );
    const inv = await invoiceOf(m, smallOwner);
    expect(inv).toMatchObject({
      gstRegistered: false,
      cgstPaise: 0,
      sgstPaise: 0,
      totalPaise: 200000,
      number: `INV/${fy}/0001`, // each gym has its own series
    });
    expect(inv.lines.every((l) => l.taxRateBps === 0)).toBe(true);
  });

  it('keeps numbers gap-free: parallel sales and failed sales', async () => {
    const before = (await as(frontDesk).get('/v1/invoices?pageSize=1').expect(200)).body.items[0];
    const last = Number(before.number.split('/')[2]);

    const memberIds = await Promise.all([1, 2, 3, 4, 5].map(() => newMember()));
    const sold = await Promise.all(
      memberIds.map((memberId) => sell({ memberId, planId: plan.id })),
    );
    const numbers = sold.map((m) => Number(m.invoice!.number.split('/')[2])).sort((a, b) => a - b);
    expect(numbers).toEqual([1, 2, 3, 4, 5].map((n) => last + n));

    // A sale that fails (overlap) must not burn a number.
    await as(frontDesk)
      .post('/v1/memberships', { memberId: memberIds[0], planId: plan.id, startDate: today })
      .expect(400);
    const next = await sell({ memberId: await newMember(), planId: plan.id });
    expect(Number(next.invoice!.number.split('/')[2])).toBe(last + 6);
  });

  it('rejects a payment at the sale larger than the invoice, rolling the sale back', async () => {
    const memberId = await newMember();
    const res = await as(frontDesk)
      .post('/v1/memberships', {
        memberId,
        planId: plan.id,
        payment: { amountPaise: 999999, mode: 'CASH' },
      })
      .expect(400);
    expect(res.body.issues[0].path).toBe('payment.amountPaise');
    const list = await as(frontDesk).get(`/v1/memberships?memberId=${memberId}`).expect(200);
    expect(list.body.total).toBe(0);
  });

  it('lets only owners/managers cancel, and only invoices without payments', async () => {
    const paid = await sell({
      memberId: await newMember(),
      planId: plan.id,
      payment: { amountPaise: 1000, mode: 'CASH' },
    });
    const unpaid = await sell({ memberId: await newMember(), planId: plan.id });

    await as(frontDesk)
      .post(`/v1/invoices/${unpaid.invoice!.id}/cancel`, { reason: 'Wrong plan' })
      .expect(403);
    await as(owner)
      .post(`/v1/invoices/${paid.invoice!.id}/cancel`, { reason: 'Wrong plan' })
      .expect(409);
    const cancelled = await as(owner)
      .post(`/v1/invoices/${unpaid.invoice!.id}/cancel`, { reason: 'Wrong plan' })
      .expect(200);
    expect(cancelled.body).toMatchObject({ status: 'CANCELLED', duePaise: 0 });
    await as(frontDesk)
      .post(`/v1/invoices/${unpaid.invoice!.id}/payments`, { amountPaise: 100, mode: 'CASH' })
      .expect(409);
  });

  it('cancelling a membership cancels its unpaid invoice, but keeps a part-paid one', async () => {
    const unpaid = await sell({ memberId: await newMember(), planId: plan.id });
    await as(frontDesk)
      .post(`/v1/memberships/${unpaid.id}/cancel`, { reason: 'Wrong plan' })
      .expect(403);
    const cancelled = await as(owner)
      .post(`/v1/memberships/${unpaid.id}/cancel`, { reason: 'Wrong plan' })
      .expect(200);
    expect(cancelled.body.invoice).toMatchObject({ status: 'CANCELLED' });
    const dues = await as(owner).get('/v1/invoices?status=DUE&pageSize=100').expect(200);
    expect(dues.body.items.some((i: { id: string }) => i.id === unpaid.invoice!.id)).toBe(false);

    // Money was taken: the receptionist may cancel the membership; the invoice keeps its payment.
    const partPaid = await sell({
      memberId: await newMember(),
      planId: plan.id,
      payment: { amountPaise: 5000, mode: 'CASH' },
    });
    const kept = await as(frontDesk)
      .post(`/v1/memberships/${partPaid.id}/cancel`, { reason: 'Moved city' })
      .expect(200);
    expect(kept.body.invoice).toMatchObject({ status: 'PARTLY_PAID', paidPaise: 5000 });
  });

  it('keeps billing to billing roles and to the gym that issued it', async () => {
    const m = await sell({ memberId: await newMember(), planId: plan.id });
    await as(trainer).get('/v1/invoices').expect(403);
    await as(trainer).get(`/v1/invoices/${m.invoice!.id}`).expect(403);
    // Membership reads must not leak invoice amounts to roles without billing.read.
    const seenByTrainer = await as(trainer).get(`/v1/memberships/${m.id}`).expect(200);
    expect(seenByTrainer.body.invoice).toBeNull();
    const seenByDesk = await as(frontDesk).get(`/v1/memberships/${m.id}`).expect(200);
    expect(seenByDesk.body.invoice).not.toBeNull();

    await as(smallOwner).get(`/v1/invoices/${m.invoice!.id}`).expect(404);
    await as(smallOwner)
      .post(`/v1/invoices/${m.invoice!.id}/payments`, { amountPaise: 100, mode: 'CASH' })
      .expect(404);
    const theirs = await as(smallOwner).get('/v1/invoices?pageSize=100').expect(200);
    expect(theirs.body.items.every((i: { number: string }) => i.number !== m.invoice!.number)).toBe(
      true,
    );
  });
});
