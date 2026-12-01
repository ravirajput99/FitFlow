import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import type { Prisma } from '@fitflow/db';
import {
  PERMISSIONS,
  type StaffCreate,
  type StaffDto,
  type StaffUpdate,
  type TrainerOption,
} from '@fitflow/shared';
import { AuditService } from '../audit/audit.service';
import { callerCan, currentContext } from '../common/request-context';
import { fieldError } from '../common/zod';
import { TenantDbService } from '../prisma/tenant-db.service';

type StaffUser = Prisma.UserGetPayload<{ include: { role: true } }>;

/** Never includes the password hash, so it is also what goes into the audit log. */
function toStaffDto(u: StaffUser): StaffDto {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    phone: u.phone,
    roleKey: u.role?.key ?? null,
    roleName: u.role?.name ?? null,
    isActive: u.isActive,
    lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
    createdAt: u.createdAt.toISOString(),
  };
}

const STAFF = { role: { key: { not: 'MEMBER' } } } satisfies Prisma.UserWhereInput;

/** Staff logins of the gym. Members get their login from the app (OTP), never from here. */
@Injectable()
export class StaffService {
  constructor(
    private readonly db: TenantDbService,
    private readonly audit: AuditService,
  ) {}

  // shortcut: no paging (a gym has a handful of staff); add it if chains list 100+ logins.
  async list(): Promise<StaffDto[]> {
    const users = await this.db.client.user.findMany({
      where: STAFF,
      include: { role: true },
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
      take: 200,
    });
    return users.map(toStaffDto);
  }

  async trainers(): Promise<TrainerOption[]> {
    return this.db.client.user.findMany({
      where: { isActive: true, role: { key: 'TRAINER' } },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
      take: 200,
    });
  }

  async create(input: StaffCreate): Promise<StaffDto> {
    // Managers run the gym day to day; only the owner (roles.manage) appoints them.
    if (input.roleKey === 'MANAGER' && !callerCan(PERMISSIONS.ROLES_MANAGE)) {
      throw new ForbiddenException('Only the owner can add managers');
    }
    const role = await this.db.client.role.findFirst({ where: { key: input.roleKey } });
    if (!role) throw fieldError('roleKey', 'Unknown role');
    // Logins are unique per gym by email and by mobile (a member's app login counts too).
    const taken = await this.db.client.user.findFirst({
      where: {
        OR: [
          ...(input.email ? [{ email: input.email }] : []),
          ...(input.phone ? [{ phone: input.phone }] : []),
        ],
      },
      select: { email: true },
    });
    if (taken) {
      throw input.email && taken.email === input.email
        ? fieldError('email', 'Another login already uses this email')
        : fieldError('phone', 'Another login (staff or member app) already uses this mobile');
    }

    const user = await this.db.client.user.create({
      data: {
        gymId: this.db.gymId,
        roleId: role.id,
        name: input.name,
        email: input.email,
        phone: input.phone,
        passwordHash: input.password ? await bcrypt.hash(input.password, 10) : null,
      },
      include: { role: true },
    });
    const dto = toStaffDto(user);
    await this.audit.record({ action: 'create', entity: 'User', entityId: user.id, after: dto });
    return dto;
  }

  /** Deactivating or resetting a password also ends the person's sessions. */
  async update(id: string, input: StaffUpdate): Promise<StaffDto> {
    const gymId = this.db.gymId;
    const before = await this.db.client.user.findFirst({
      where: { id, ...STAFF },
      include: { role: true },
    });
    if (!before) throw new NotFoundException('Staff login not found');
    if (before.id === currentContext().userId) {
      throw new ForbiddenException('You cannot change your own login here');
    }
    if (before.role?.key === 'OWNER') throw new ForbiddenException('The owner login is fixed');
    if (before.role?.key === 'MANAGER' && !callerCan(PERMISSIONS.ROLES_MANAGE)) {
      throw new ForbiddenException('Only the owner can change managers');
    }

    const after = await this.db.transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id, gymId },
        data: {
          isActive: input.isActive,
          ...(input.password && {
            passwordHash: await bcrypt.hash(input.password, 10),
            failedLoginCount: 0,
            lockedUntil: null,
          }),
        },
        include: { role: true },
      });
      await tx.refreshToken.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await this.audit.record(
        {
          action: input.password ? 'password-reset' : 'update',
          entity: 'User',
          entityId: id,
          before: toStaffDto(before),
          after: toStaffDto(user),
        },
        tx,
      );
      return user;
    });
    return toStaffDto(after);
  }
}
