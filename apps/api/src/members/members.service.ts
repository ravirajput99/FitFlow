import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@fitflow/db';
import {
  fromDateOnly,
  type MemberCreate,
  type MemberImport,
  type MemberDto,
  type MemberListQuery,
  type MemberUpdate,
  type Paginated,
} from '@fitflow/shared';
import { AuditService } from '../audit/audit.service';
import { fieldError } from '../common/zod';
import { TenantDbService } from '../prisma/tenant-db.service';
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
            where: { status: { not: 'CANCELLED' }, startDate: { lte: today } },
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
   * Bulk import from a spreadsheet: all or nothing. Rows whose mobile already belongs to a
   * member are refused, so importing the same file twice cannot create duplicates.
   */
  async import(input: MemberImport): Promise<{ created: number; codes: string[] }> {
    const gymId = this.db.gymId;
    // One person per mobile: no repeats inside the file, and nobody who is already a member.
    const issues: { path: string; message: string }[] = [];
    const rowOfPhone = new Map<string, number>();
    input.rows.forEach((r, i) => {
      const first = rowOfPhone.get(r.phone);
      if (first === undefined) rowOfPhone.set(r.phone, i);
      else issues.push({ path: `rows.${i}.phone`, message: `Same mobile as row ${first + 2}` });
    });
    const existing = await this.db.client.member.findMany({
      where: { deletedAt: null, phone: { in: [...rowOfPhone.keys()] } },
      select: { phone: true, memberCode: true },
    });
    for (const e of existing) {
      issues.push({
        path: `rows.${rowOfPhone.get(e.phone)}.phone`,
        message: `Already a member (${e.memberCode})`,
      });
    }
    if (issues.length) {
      throw new BadRequestException({
        message: 'Some rows repeat a mobile number. Nothing was imported.',
        issues,
      });
    }
    const codes = await this.db.transaction(async (tx) => {
      const codes = await this.allocateCodes(tx, input.rows.length);
      await tx.member.createMany({
        data: input.rows.map((r, i) => ({
          ...this.toData(r),
          firstName: r.firstName,
          phone: r.phone,
          tags: r.tags,
          gymId,
          memberCode: codes[i]!,
        })),
      });
      await this.audit.record(
        { action: 'import', entity: 'Member', after: { count: codes.length, codes } },
        tx,
      );
      return codes;
    });
    return { created: codes.length, codes };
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
    if (input.trainerId) {
      const trainer = await this.db.client.user.findFirst({
        where: { id: input.trainerId, isActive: true, role: { key: 'TRAINER' } },
      });
      if (!trainer) throw fieldError('trainerId', 'Pick an active trainer');
    }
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
