import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@fitflow/db';
import {
  PERMISSIONS,
  addDays,
  daysBetween,
  fromDateOnly,
  membershipDisplayStatus,
  toDateOnly,
  type MembershipCancel,
  type MembershipCreate,
  type MembershipDto,
  type MembershipFreeze,
  type MembershipListQuery,
  type Paginated,
  type PtSessionCreate,
  type PtSessionDto,
} from '@fitflow/shared';
import { AuditService } from '../audit/audit.service';
import { callerCan, currentContext } from '../common/request-context';
import { fieldError } from '../common/zod';
import { InvoicesService } from '../invoices/invoices.service';
import { TenantDbService } from '../prisma/tenant-db.service';
import { assertActiveTrainer } from '../staff/trainers';
import { MEMBERSHIP_INCLUDE, toMembershipDto, type MembershipWithPlan } from './membership.mapper';

/** Start dates may be back- or forward-dated by up to a year (late entry, advance sale). */
const MAX_START_OFFSET_DAYS = 366;

/**
 * Selling, renewing, freezing and cancelling memberships.
 *
 * Every write locks the member's row first, so two staff working on the same member at
 * once cannot create overlapping memberships or shift dates on top of each other.
 * Dates are inclusive "YYYY-MM-DD" values in the gym's time zone.
 */
@Injectable()
export class MembershipsService {
  constructor(
    private readonly db: TenantDbService,
    private readonly audit: AuditService,
    private readonly invoices: InvoicesService,
  ) {}

  async list(query: MembershipListQuery): Promise<Paginated<MembershipDto>> {
    const today = await this.db.today();
    const where: Prisma.MembershipWhereInput = {
      ...(query.memberId && { memberId: query.memberId }),
      ...(query.trainerId && { trainerId: query.trainerId }),
      ...(query.status === 'running' && {
        status: { in: ['ACTIVE', 'FROZEN'] },
        endDate: { gte: fromDateOnly(today) },
      }),
    };
    const [rows, total] = await Promise.all([
      this.db.client.membership.findMany({
        where,
        include: MEMBERSHIP_INCLUDE,
        orderBy: [{ startDate: 'desc' }, { createdAt: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.db.client.membership.count({ where }),
    ]);
    return {
      items: rows.map((m) => toDto(m, today)),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  async get(id: string): Promise<MembershipDto> {
    const today = await this.db.today();
    const m = await this.db.client.membership.findFirst({
      where: { id },
      include: MEMBERSHIP_INCLUDE,
    });
    if (!m) throw new NotFoundException('Membership not found');
    return toDto(m, today);
  }

  /**
   * Sells a plan and issues its invoice in one transaction, optionally recording money taken
   * at the counter. Without a start date it continues after the member's current membership.
   */
  async create(input: MembershipCreate): Promise<MembershipDto> {
    const gymId = this.db.gymId;
    const today = await this.db.today();
    if (input.payment && !callerCan(PERMISSIONS.BILLING_WRITE)) {
      throw new ForbiddenException('Missing permission: billing.write');
    }

    const created = await this.db.transaction(async (tx) => {
      // Both IDs come from the client: check they belong to this gym (FK checks skip RLS).
      const member = await tx.member.findFirst({
        where: { id: input.memberId, gymId, deletedAt: null },
        select: { id: true, firstName: true, lastName: true, phone: true, address: true },
      });
      if (!member) throw fieldError('memberId', 'Member not found');
      await lockMember(tx, member.id);

      const plan = await tx.plan.findFirst({ where: { id: input.planId, gymId } });
      if (!plan) throw fieldError('planId', 'Plan not found');
      if (!plan.isActive) throw fieldError('planId', 'This plan is no longer sold');
      // A PT package runs next to the gym membership: it needs a trainer, never overlaps-checks.
      const pt = plan.kind === 'PT';
      if (pt && !input.trainerId) throw fieldError('trainerId', 'Choose the trainer');
      if (!pt && input.trainerId) throw fieldError('trainerId', 'Only PT packages have a trainer');
      if (input.trainerId) await assertActiveTrainer(this.db.client, input.trainerId);
      if (input.discountPaise > plan.pricePaise) {
        throw fieldError('discountPaise', 'Discount cannot be more than the plan price');
      }

      const history = await tx.membership.findMany({
        where: { gymId, memberId: member.id, plan: { kind: plan.kind } },
        orderBy: { endDate: 'desc' },
      });
      const live = history.filter((m) => m.status !== 'CANCELLED');

      // Renewal: continue the day after the latest membership, unless it has already lapsed.
      // PT packages start today (sessions, not dates, are what runs out).
      const latestEnd = live[0] && !pt ? toDateOnly(live[0].endDate) : null;
      const startDate =
        input.startDate ?? (latestEnd && latestEnd >= today ? addDays(latestEnd, 1) : today);
      if (Math.abs(daysBetween(today, startDate)) > MAX_START_OFFSET_DAYS) {
        throw fieldError('startDate', 'Start date must be within a year of today');
      }
      const endDate = addDays(startDate, plan.durationDays - 1);

      const clash =
        !pt &&
        live.find((m) => toDateOnly(m.startDate) <= endDate && toDateOnly(m.endDate) >= startDate);
      if (clash) {
        throw fieldError(
          'startDate',
          `Overlaps the membership from ${toDateOnly(clash.startDate)} to ${toDateOnly(clash.endDate)}`,
        );
      }

      const membership = await tx.membership.create({
        data: {
          gymId,
          memberId: member.id,
          planId: plan.id,
          startDate: fromDateOnly(startDate),
          endDate: fromDateOnly(endDate),
          // Copied from the plan so later price changes don't rewrite history.
          pricePaise: plan.pricePaise,
          discountPaise: input.discountPaise,
          joiningFeePaise: history.length === 0 ? plan.joiningFeePaise : 0,
          notes: input.notes,
          trainerId: pt ? input.trainerId : null,
          sessions: pt ? plan.sessions : null,
        },
      });
      await this.audit.record(
        { action: 'create', entity: 'Membership', entityId: membership.id, after: membership },
        tx,
      );

      const invoice = await this.invoices.issueForMembership(tx, {
        today,
        member,
        membership,
        plan,
      });
      if (input.payment) {
        await this.invoices.addPayment(tx, invoice, input.payment, today, 'payment.amountPaise');
      }
      return tx.membership.findUniqueOrThrow({
        where: { id: membership.id },
        include: MEMBERSHIP_INCLUDE,
      });
    });
    return toDto(created, today);
  }

  /** Pauses a running membership from `fromDate` (default today). */
  async freeze(id: string, input: MembershipFreeze): Promise<MembershipDto> {
    return this.change(id, 'freeze', async (tx, m, today) => {
      const startDate = toDateOnly(m.startDate);
      const status = membershipDisplayStatus(
        { status: m.status, startDate, endDate: toDateOnly(m.endDate) },
        today,
      );
      if (status !== 'ACTIVE')
        throw new ConflictException('Only a running membership can be frozen');
      const from = input.fromDate ?? today;
      if (from > today) throw fieldError('fromDate', 'A freeze cannot start in the future');
      if (from < startDate) {
        throw fieldError('fromDate', 'A freeze cannot start before the membership does');
      }
      // Days before the last resume were already added to the end date by that freeze.
      const resumedOn = m.resumedOn ? toDateOnly(m.resumedOn) : null;
      if (resumedOn && from < resumedOn) {
        throw fieldError('fromDate', `Overlaps an earlier freeze; start on ${resumedOn} or later`);
      }
      return tx.membership.update({
        where: { id: m.id, gymId: m.gymId },
        data: { status: 'FROZEN', frozenFrom: fromDateOnly(from) },
        include: MEMBERSHIP_INCLUDE,
      });
    });
  }

  /**
   * Resumes a frozen membership. The end date moves out by the days spent frozen, and any
   * renewals already sold after a gym membership move by the same amount so they still
   * follow on. PT packages never chain, so unfreezing one moves nothing else.
   */
  async unfreeze(id: string): Promise<MembershipDto> {
    return this.change(id, 'unfreeze', async (tx, m, today) => {
      if (m.status !== 'FROZEN' || !m.frozenFrom) {
        throw new ConflictException('This membership is not frozen');
      }
      const days = Math.max(0, daysBetween(toDateOnly(m.frozenFrom), today));
      if (days > 0 && m.plan.kind === 'MEMBERSHIP') {
        const later = await tx.membership.findMany({
          where: {
            gymId: m.gymId,
            memberId: m.memberId,
            status: { not: 'CANCELLED' },
            plan: { kind: 'MEMBERSHIP' },
            startDate: { gt: m.endDate },
          },
        });
        for (const l of later) {
          await tx.membership.update({
            where: { id: l.id, gymId: m.gymId },
            data: {
              startDate: fromDateOnly(addDays(toDateOnly(l.startDate), days)),
              endDate: fromDateOnly(addDays(toDateOnly(l.endDate), days)),
            },
          });
        }
      }
      return tx.membership.update({
        where: { id: m.id, gymId: m.gymId },
        data: {
          status: 'ACTIVE',
          frozenFrom: null,
          resumedOn: fromDateOnly(today),
          frozenDays: { increment: days },
          endDate: fromDateOnly(addDays(toDateOnly(m.endDate), days)),
        },
        include: MEMBERSHIP_INCLUDE,
      });
    });
  }

  /**
   * Cancels a membership. An invoice with no payments yet is cancelled with it, which needs
   * billing.refund like any invoice cancel. Money already paid stays (refunds: not yet built).
   */
  async cancel(id: string, input: MembershipCancel): Promise<MembershipDto> {
    return this.change(id, 'cancel', async (tx, m) => {
      if (m.status === 'CANCELLED') throw new ConflictException('Already cancelled');
      if (m.invoice?.status === 'UNPAID') {
        if (!callerCan(PERMISSIONS.BILLING_REFUND)) {
          throw new ForbiddenException(
            'This membership has an unpaid invoice. An owner or manager must cancel it, so the invoice is cancelled too.',
          );
        }
        const reason = `Membership cancelled: ${input.reason}`;
        await this.invoices.cancelInTx(tx, m.invoice.id, m.gymId, reason);
      }
      return tx.membership.update({
        where: { id: m.id, gymId: m.gymId },
        data: {
          status: 'CANCELLED',
          cancelledAt: new Date(),
          cancelReason: input.reason,
          frozenFrom: null,
        },
        include: MEMBERSHIP_INCLUDE,
      });
    });
  }

  /** Sessions used from a PT package, newest first. */
  async ptSessions(id: string): Promise<PtSessionDto[]> {
    const rows = await this.db.client.ptSession.findMany({
      where: { membershipId: id },
      include: { loggedBy: { select: { name: true } } },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      take: 500,
    });
    return rows.map((s) => ({
      id: s.id,
      membershipId: s.membershipId,
      date: toDateOnly(s.date),
      notes: s.notes,
      loggedByName: s.loggedBy?.name ?? null,
      createdAt: s.createdAt.toISOString(),
    }));
  }

  /** Uses one session of a running PT package (on `date`, default today). */
  async logPtSession(id: string, input: PtSessionCreate): Promise<MembershipDto> {
    const today = await this.db.today();
    const date = input.date ?? today;
    if (date > today) throw fieldError('date', 'Date cannot be in the future');
    return this.change(id, 'pt-session', async (tx, m) => {
      if (m.plan.kind !== 'PT' || !m.sessions) {
        throw new ConflictException('This is not a personal-training package');
      }
      if (m.status !== 'ACTIVE' || date < toDateOnly(m.startDate) || date > toDateOnly(m.endDate)) {
        throw new ConflictException('The package is not running on that day');
      }
      if (m._count.ptSessions >= m.sessions) {
        throw new ConflictException('All sessions in this package are used');
      }
      await tx.ptSession.create({
        data: {
          gymId: m.gymId,
          membershipId: m.id,
          memberId: m.memberId,
          date: fromDateOnly(date),
          notes: input.notes,
          loggedById: currentContext().userId,
        },
      });
      return tx.membership.findFirstOrThrow({
        where: { id, gymId: m.gymId },
        include: MEMBERSHIP_INCLUDE,
      });
    });
  }

  /** Undoes a session logged by mistake. */
  async removePtSession(sessionId: string): Promise<MembershipDto> {
    const session = await this.db.client.ptSession.findFirst({ where: { id: sessionId } });
    if (!session) throw new NotFoundException('Session not found');
    return this.change(session.membershipId, 'pt-session-undo', async (tx, m) => {
      await tx.ptSession.deleteMany({ where: { id: sessionId, gymId: m.gymId } });
      return tx.membership.findFirstOrThrow({
        where: { id: m.id, gymId: m.gymId },
        include: MEMBERSHIP_INCLUDE,
      });
    });
  }

  /** Loads + locks a membership, applies `fn`, audits the change, returns the DTO. */
  private async change(
    id: string,
    action: string,
    fn: (
      tx: Prisma.TransactionClient,
      m: MembershipWithPlan,
      today: string,
    ) => Promise<MembershipWithPlan>,
  ): Promise<MembershipDto> {
    const gymId = this.db.gymId;
    const today = await this.db.today();
    const after = await this.db.transaction(async (tx) => {
      const found = await tx.membership.findFirst({
        where: { id, gymId },
        select: { memberId: true },
      });
      if (!found) throw new NotFoundException('Membership not found');
      await lockMember(tx, found.memberId);
      // Re-read after taking the lock: another request may have just changed it.
      const before = await tx.membership.findFirstOrThrow({
        where: { id, gymId },
        include: MEMBERSHIP_INCLUDE,
      });
      const updated = await fn(tx, before, today);
      await this.audit.record(
        { action, entity: 'Membership', entityId: id, before, after: updated },
        tx,
      );
      return updated;
    });
    return toDto(after, today);
  }
}

/** Invoice amounts are billing data: hidden from roles without billing.read (e.g. trainers). */
function toDto(m: MembershipWithPlan, today: string): MembershipDto {
  const dto = toMembershipDto(m, today);
  return callerCan(PERMISSIONS.BILLING_READ) ? dto : { ...dto, invoice: null };
}

/** Row lock on the member: serialises membership changes for one member. */
async function lockMember(tx: Prisma.TransactionClient, memberId: string) {
  await tx.$executeRaw`SELECT 1 FROM "Member" WHERE "id" = ${memberId} FOR NO KEY UPDATE`;
}
