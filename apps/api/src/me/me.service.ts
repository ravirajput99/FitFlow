import { ForbiddenException, Injectable } from '@nestjs/common';
import {
  type CheckInCodeDto,
  type MeasurementDto,
  type MemberHomeDto,
  type ProgramDto,
} from '@fitflow/shared';
import { issueCheckInCode } from '../attendance/check-in-code';
import { currentContext } from '../common/request-context';
import { env } from '../config/env';
import { memberDuePaise } from '../invoices/dues';
import {
  WITH_PLAN_NAME,
  pickCurrentMembership,
  toMembershipDto,
} from '../memberships/membership.mapper';
import { TenantDbService } from '../prisma/tenant-db.service';
import { MeasurementsService } from '../training/measurements.service';
import { ProgramsService } from '../training/programs.service';

/**
 * Self-service for the member app. Members hold no staff permissions: every route here
 * works only on the member linked to the caller's login, never on an ID from the client.
 */
@Injectable()
export class MeService {
  constructor(
    private readonly db: TenantDbService,
    private readonly programs: ProgramsService,
    private readonly measurements: MeasurementsService,
  ) {}

  /** The caller's own member record; staff logins get 403. */
  async member() {
    const member = await this.db.client.member.findFirst({
      where: { userId: currentContext().userId, deletedAt: null },
      include: { trainer: { select: { name: true } } },
    });
    if (!member) throw new ForbiddenException('Only members can use this');
    return member;
  }

  async home(): Promise<MemberHomeDto> {
    const member = await this.member();
    const today = await this.db.today();
    const [memberships, duePaise, lastCheckIn, gym] = await Promise.all([
      this.db.client.membership.findMany({
        where: { memberId: member.id, status: { not: 'CANCELLED' } },
        orderBy: { startDate: 'desc' },
        take: 10,
        include: WITH_PLAN_NAME,
      }),
      memberDuePaise(this.db.client, member.id),
      this.db.client.checkIn.findFirst({
        where: { memberId: member.id },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
      }),
      this.db.client.gym.findUniqueOrThrow({
        where: { id: this.db.gymId },
        select: { name: true, openingHours: true },
      }),
    ]);
    const current = pickCurrentMembership(memberships, today);
    const row = current && memberships.find((m) => m.id === current.id);
    return {
      member: {
        id: member.id,
        memberCode: member.memberCode,
        fullName: [member.firstName, member.lastName].filter(Boolean).join(' '),
        phone: member.phone,
      },
      gym,
      membership: row ? toMembershipDto(row, today) : null,
      duePaise,
      trainerName: member.trainer?.name ?? null,
      lastCheckInAt: lastCheckIn?.createdAt.toISOString() ?? null,
    };
  }

  async plans(): Promise<{ workout: ProgramDto | null; diet: ProgramDto | null }> {
    return this.programs.current((await this.member()).id);
  }

  async progress(): Promise<MeasurementDto[]> {
    return this.measurements.list((await this.member()).id);
  }

  async checkInCode(): Promise<CheckInCodeDto> {
    return issueCheckInCode(env().JWT_ACCESS_SECRET, (await this.member()).id);
  }
}
