import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@fitflow/db';
import {
  PERMISSIONS,
  fromDateOnly,
  type MemberCreate,
  type MemberImport,
  type MemberImportResult,
  type MemberDto,
  type MemberListQuery,
  type MemberUpdate,
  type Paginated,
} from '@fitflow/shared';
import { AuditService } from '../audit/audit.service';
import { callerCan } from '../common/request-context';
import { TenantDbService } from '../prisma/tenant-db.service';
import { assertActiveTrainer } from '../staff/trainers';
import { WITH_PLAN_NAME, pickCurrentMembership } from '../memberships/membership.mapper';
import { toMemberDto } from './member.mapper';

/**
 * Reference pattern for gym-scoped modules:
 *  - simple reads/writes go through `db.client` (gym scoping is automatic);
 *  - multi-step writes use `db.transaction` and pass `gymId` explicitly;
 *  - every change is written to the audit log.
 */
@Injectable()
export class MembersService {
  constructor(
    private readonly db: TenantDbService,
    private readonly audit: AuditService,
  ) {}

  async list(query: MemberListQuery): Promise<Paginated<MemberDto>> {
    const where: Prisma.MemberWhereInput = { deletedAt: null };
    if (query.trainerId) where.trainerId = query.trainerId;
    if (query.search) {
      const s = query.search;
      const digits = s.replace(/\D/g, '');
      where.OR = [
        { firstName: { contains: s, mode: 'insensitive' } },
        { lastName: { contains: s, mode: 'insensitive' } },
        { memberCode: { contains: s, mode: 'insensitive' } },
        { email: { contains: s, mode: 'insensitive' } },
        ...(digits.length >= 3 ? [{ phone: { contains: digits } }] : []),
      ];
    }

    const todayIso = await this.db.today();
    const today = fromDateOnly(todayIso);
    const [items, total] = await Promise.all([
      this.db.client.member.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        // Memberships never overlap, so the latest one that has started is either running
        // (or frozen) today, or the most recent past one.
        include: {
          memberships: {
            where: {
              status: { not: 'CANCELLED' },
              plan: { kind: 'MEMBERSHIP' },
              startDate: { lte: today },
            },
            orderBy: { startDate: 'desc' },
            take: 1,
            include: WITH_PLAN_NAME,
          },
        },
      }),
      this.db.client.member.count({ where }),
    ]);
    // Renewals sold in advance, for members with nothing running today (one query per page).
    const upcoming = await this.db.client.membership.findMany({
      where: {
        memberId: { in: items.map((m) => m.id) },
        status: { not: 'CANCELLED' },
        plan: { kind: 'MEMBERSHIP' },
        startDate: { gt: today },
      },
      orderBy: { startDate: 'asc' },
      include: WITH_PLAN_NAME,
    });
    return {
      items: items.map((m) => ({
        ...toMemberDto(m),
        currentMembership: pickCurrentMembership(
          [...m.memberships, ...upcoming.filter((u) => u.memberId === m.id)],
          todayIso,
        ),
      })),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  /** Also returns removed members (read-only, with deletedAt), so their invoices still link. */
  async get(id: string): Promise<MemberDto> {
    const member = await this.db.client.member.findFirst({ where: { id } });
    if (!member) throw new NotFoundException('Member not found');
    return toMemberDto(member);
  }

  async create(input: MemberCreate): Promise<MemberDto> {
    await this.assertRefs(input);
    return toMemberDto(await this.db.transaction((tx) => this.createInTx(tx, input)));
  }

  /** Creates a member inside the caller's transaction (also used when converting a lead). */
  async createInTx(tx: Prisma.TransactionClient, input: MemberCreate) {
    const gymId = this.db.gymId;
    const [memberCode] = await this.allocateCodes(tx, 1);
    const created = await tx.member.create({
      data: {
        ...this.toData(input),
        firstName: input.firstName,
        phone: input.phone,
        tags: input.tags,
        gymId,
        memberCode: memberCode!,
      },
    });
    await this.audit.record(
      { action: 'create', entity: 'Member', entityId: created.id, after: created },
      tx,
    );
    return created;
  }

  /**
   * Bulk import from a spreadsheet, often exported from the gym's previous software. All or
   * nothing per request. Rows whose mobile already belongs to a member are skipped, so a file
   * can be sent again after a failure without creating duplicates. A row may bring its current
   * membership: it keeps its dates and gets no invoice (the old software billed it).
   */
  async import(input: MemberImport): Promise<MemberImportResult> {
    const gymId = this.db.gymId;
    const issues: { path: string; message: string }[] = [];
    const rowOfPhone = new Map<string, number>();
    input.rows.forEach((r, i) => {
      const first = rowOfPhone.get(r.phone);
      if (first === undefined) rowOfPhone.set(r.phone, i);
      else issues.push({ path: `rows.${i}.phone`, message: `Same mobile as row ${first + 2}` });
    });
    // Foreign-key checks bypass RLS: a plan must be one of this gym's gym-access plans.
    const planIds = [...new Set(input.rows.flatMap((r) => r.membership?.planId ?? []))];
    if (planIds.length && !callerCan(PERMISSIONS.MEMBERSHIPS_WRITE)) {
      throw new ForbiddenException('Bringing memberships over needs permission to sell them');
    }
    const plans = await this.db.client.plan.findMany({
      where: { id: { in: planIds }, kind: 'MEMBERSHIP' },
      select: { id: true },
    });
    const knownPlans = new Set(plans.map((p) => p.id));
    input.rows.forEach((r, i) => {
      if (r.membership && !knownPlans.has(r.membership.planId)) {
        issues.push({ path: `rows.${i}.membership.planId`, message: 'Plan not found' });
      }
    });
    if (issues.length) {
      throw new BadRequestException({
        message: 'Some rows have problems. Nothing was imported.',
        issues,
      });
    }

    const today = await this.db.today();
    return this.db.transaction(async (tx) => {
      // Member codes are allocated under this lock too, so two imports of the same file at
      // once cannot both pass the "already a member" check.
      await tx.$queryRaw`SELECT 1 FROM "Gym" WHERE "id" = ${gymId} FOR NO KEY UPDATE`;
      const existing = await tx.member.findMany({
        where: { gymId, deletedAt: null, phone: { in: [...rowOfPhone.keys()] } },
        select: { phone: true, memberCode: true },
      });
      const codeOfPhone = new Map(existing.map((e) => [e.phone, e.memberCode]));
      const skipped = input.rows.flatMap((r, row) => {
        const memberCode = codeOfPhone.get(r.phone);
        return memberCode ? [{ row, memberCode }] : [];
      });
      const fresh = input.rows.filter((r) => !codeOfPhone.has(r.phone));
      if (!fresh.length) return { created: 0, codes: [], skipped };

      const codes = await this.allocateCodes(tx, fresh.length);
      const created = await tx.member.createManyAndReturn({
        data: fresh.map((r, i) => ({
          ...this.toData(r),
          firstName: r.firstName,
          phone: r.phone,
          tags: r.tags,
          gymId,
          memberCode: codes[i]!,
        })),
        select: { id: true, memberCode: true },
      });
      const idOfCode = new Map(created.map((m) => [m.memberCode, m.id]));
      const memberships = fresh.flatMap((r, i) =>
        r.membership
          ? [
              {
                gymId,
                memberId: idOfCode.get(codes[i]!)!,
                planId: r.membership.planId,
                startDate: fromDateOnly(r.membership.startDate),
                endDate: fromDateOnly(r.membership.endDate),
                status: r.membership.endDate < today ? ('EXPIRED' as const) : ('ACTIVE' as const),
                pricePaise: 0,
                notes: 'Brought over from the previous software',
              },
            ]
          : [],
      );
      await tx.membership.createMany({ data: memberships });
      await this.audit.record(
        {
          action: 'import',
          entity: 'Member',
          after: { count: codes.length, codes, memberships: memberships.length, skipped },
        },
        tx,
      );
      return { created: codes.length, codes, skipped };
    });
  }

  /** Next member codes (M0001…). The gym row update locks it, so codes never repeat. */
  private async allocateCodes(tx: Prisma.TransactionClient, count: number): Promise<string[]> {
    const gym = await tx.gym.update({
      where: { id: this.db.gymId },
      data: { nextMemberNumber: { increment: count } },
      select: { nextMemberNumber: true, memberCodePrefix: true },
    });
    const first = gym.nextMemberNumber - count;
    return Array.from(
      { length: count },
      (_, i) => `${gym.memberCodePrefix}${String(first + i).padStart(4, '0')}`,
    );
  }

  async update(id: string, input: MemberUpdate): Promise<MemberDto> {
    const before = await this.findActive(id);
    // An unchanged trainer may have left since; only a newly picked one must be active.
    await this.assertRefs({
      ...input,
      trainerId: input.trainerId === before.trainerId ? undefined : input.trainerId,
    });

    const after = await this.db.client.member.update({
      where: { id },
      data: { ...this.toData(input), tags: input.tags },
    });
    await this.audit.record({ action: 'update', entity: 'Member', entityId: id, before, after });
    return toMemberDto(after);
  }

  /**
   * Soft delete: invoices and attendance history keep pointing at the member.
   * Their member-app login is switched off and its sessions ended, so a removed member
   * cannot keep using the app on a still-valid refresh token.
   */
  async remove(id: string): Promise<void> {
    const gymId = this.db.gymId;
    const before = await this.findActive(id);
    await this.db.transaction(async (tx) => {
      const now = new Date();
      await tx.member.update({ where: { id, gymId }, data: { deletedAt: now } });
      if (before.userId) {
        // Only MEMBER logins: never disable a staff account through the members screen.
        const disabled = await tx.user.updateMany({
          where: { id: before.userId, gymId, role: { key: 'MEMBER' } },
          data: { isActive: false },
        });
        if (disabled.count) {
          await tx.refreshToken.updateMany({
            where: { userId: before.userId, revokedAt: null },
            data: { revokedAt: now },
          });
        }
      }
      await this.audit.record({ action: 'delete', entity: 'Member', entityId: id, before }, tx);
    });
  }

  private async findActive(id: string) {
    const member = await this.db.client.member.findFirst({ where: { id, deletedAt: null } });
    if (!member) throw new NotFoundException('Member not found');
    return member;
  }

  /** Foreign-key checks skip RLS: make sure IDs from the client belong to this gym. */
  private async assertRefs(input: MemberUpdate) {
    if (input.branchId) {
      const branch = await this.db.client.branch.findFirst({ where: { id: input.branchId } });
      if (!branch) throw new BadRequestException('Unknown branch');
    }
    if (input.trainerId) await assertActiveTrainer(this.db.client, input.trainerId);
  }

  /** Maps validated input to Prisma fields (undefined = leave unchanged, null = clear). */
  private toData(input: MemberUpdate) {
    return {
      firstName: input.firstName,
      lastName: input.lastName,
      phone: input.phone,
      email: input.email,
      gender: input.gender,
      dateOfBirth: input.dateOfBirth
        ? new Date(`${input.dateOfBirth}T00:00:00Z`)
        : input.dateOfBirth,
      address: input.address,
      emergencyContactName: input.emergencyContactName,
      emergencyContactPhone: input.emergencyContactPhone,
      medicalNotes: input.medicalNotes,
      branchId: input.branchId,
      trainerId: input.trainerId,
    };
  }
}
