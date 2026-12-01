import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@fitflow/db';
import {
  PERMISSIONS,
  fromDateOnly,
  normalizeIndianMobile,
  type CheckInDto,
  type CheckInInput,
  type CheckInResultDto,
  type AttendanceListQuery,
  type MembershipDto,
  type Paginated,
} from '@fitflow/shared';
import { callerCan } from '../common/request-context';
import { env } from '../config/env';
import { MEMBERSHIP_INCLUDE, toMembershipDto } from '../memberships/membership.mapper';
import { memberDuePaise } from '../invoices/dues';
import { TenantDbService } from '../prisma/tenant-db.service';
import { memberIdFromCheckInCode } from './check-in-code';

/** A second scan of the same member within this window returns the first check-in. */
const REPEAT_WINDOW_MS = 10 * 60 * 1000;

const MEMBER_NAME = { member: { select: { memberCode: true, firstName: true, lastName: true } } };

type CheckInRow = Prisma.CheckInGetPayload<{ include: typeof MEMBER_NAME }>;

const toCheckInDto = (c: CheckInRow): CheckInDto => ({
  id: c.id,
  memberId: c.memberId,
  memberCode: c.member.memberCode,
  memberName: [c.member.firstName, c.member.lastName].filter(Boolean).join(' '),
  at: c.createdAt.toISOString(),
});

/** Front-desk check-in: only members with a running membership get in. */
@Injectable()
export class AttendanceService {
  constructor(private readonly db: TenantDbService) {}

  async checkIn(input: CheckInInput): Promise<CheckInResultDto> {
    const gymId = this.db.gymId;
    const today = await this.db.today();
    const member = await this.findMember(input.code);

    // Gym memberships never overlap: the latest one that has started counts today.
    // PT packages don't give entry on their own.
    const current = await this.db.client.membership.findFirst({
      where: {
        memberId: member.id,
        status: { not: 'CANCELLED' },
        plan: { kind: 'MEMBERSHIP' },
        startDate: { lte: fromDateOnly(today) },
      },
      orderBy: { startDate: 'desc' },
      include: MEMBERSHIP_INCLUDE,
    });
    const membership = current && toMembershipDto(current, today);
    if (membership?.displayStatus !== 'ACTIVE') throw new ConflictException(refusal(membership));

    const recent = await this.db.client.checkIn.findFirst({
      where: { memberId: member.id, createdAt: { gt: new Date(Date.now() - REPEAT_WINDOW_MS) } },
      orderBy: { createdAt: 'desc' },
      include: MEMBER_NAME,
    });
    const checkIn =
      recent ??
      (await this.db.client.checkIn.create({
        data: { gymId, memberId: member.id, date: fromDateOnly(today) },
        include: MEMBER_NAME,
      }));

    return {
      ...toCheckInDto(checkIn),
      repeat: !!recent,
      membership: {
        planName: membership.planName,
        endDate: membership.endDate,
        daysLeft: membership.daysLeft!,
      },
      duePaise: callerCan(PERMISSIONS.BILLING_READ)
        ? await memberDuePaise(this.db.client, member.id)
        : null,
    };
  }

  async list(query: AttendanceListQuery): Promise<Paginated<CheckInDto>> {
    const where: Prisma.CheckInWhereInput = {
      date: fromDateOnly(query.date ?? (await this.db.today())),
      ...(query.memberId && { memberId: query.memberId }),
    };
    const [rows, total] = await Promise.all([
      this.db.client.checkIn.findMany({
        where,
        include: MEMBER_NAME,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.db.client.checkIn.count({ where }),
    ]);
    return { items: rows.map(toCheckInDto), page: query.page, pageSize: query.pageSize, total };
  }

  /**
   * The member app's QR code, a member code (any case, e.g. from a scanner) or a mobile
   * number shared by one member.
   */
  private async findMember(code: string) {
    const fromApp = memberIdFromCheckInCode(env().JWT_ACCESS_SECRET, code);
    const phone = normalizeIndianMobile(code);
    const matches = await this.db.client.member.findMany({
      where: {
        deletedAt: null,
        ...(fromApp ? { id: fromApp } : phone ? { phone } : { memberCode: code.toUpperCase() }),
      },
      select: { id: true },
      take: 2,
    });
    if (!matches.length) throw new NotFoundException(`No member found for "${code}"`);
    if (matches.length > 1) {
      throw new ConflictException('Several members share this mobile number. Use the member code.');
    }
    return matches[0]!;
  }
}

/** Why someone cannot enter, in words the front desk can read out. */
function refusal(m: MembershipDto | null): string {
  if (!m) return 'No membership. Sell a plan first.';
  if (m.displayStatus === 'FROZEN') return `Membership is frozen (since ${m.frozenFrom}).`;
  return `Membership expired on ${m.endDate}. Renew to check in.`;
}
