import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Lead, Prisma } from '@fitflow/db';
import {
  fromDateOnly,
  memberCreateSchema,
  toDateOnly,
  type LeadCreate,
  type LeadDto,
  type LeadListQuery,
  type LeadUpdate,
  type MemberDto,
  type Paginated,
} from '@fitflow/shared';
import { AuditService } from '../audit/audit.service';
import { toMemberDto } from '../members/member.mapper';
import { MembersService } from '../members/members.service';
import { TenantDbService } from '../prisma/tenant-db.service';

const OPEN = ['NEW', 'CONTACTED', 'TRIAL'] as const;

function toLeadDto(l: Lead): LeadDto {
  return {
    id: l.id,
    name: l.name,
    phone: l.phone,
    email: l.email,
    source: l.source,
    status: l.status,
    interest: l.interest,
    notes: l.notes,
    followUpOn: l.followUpOn ? toDateOnly(l.followUpOn) : null,
    memberId: l.memberId,
    createdAt: l.createdAt.toISOString(),
    updatedAt: l.updatedAt.toISOString(),
  };
}

/** Dates arrive as "YYYY-MM-DD" (or null to clear); Prisma wants Date for DATE columns. */
const followUp = (d: string | null | undefined) => (d ? fromDateOnly(d) : d);

/** Enquiries from prospective members, their follow-ups, and conversion into members. */
@Injectable()
export class LeadsService {
  constructor(
    private readonly db: TenantDbService,
    private readonly audit: AuditService,
    private readonly members: MembersService,
  ) {}

  async list(query: LeadListQuery): Promise<Paginated<LeadDto>> {
    const today = fromDateOnly(await this.db.today());
    const where: Prisma.LeadWhereInput = {
      due: { status: { in: [...OPEN] }, followUpOn: { lte: today } },
      open: { status: { in: [...OPEN] } },
      won: { status: 'WON' as const },
      lost: { status: 'LOST' as const },
      all: {},
    }[query.view];
    if (query.search) {
      const digits = query.search.replace(/\D/g, '');
      where.OR = [
        { name: { contains: query.search, mode: 'insensitive' } },
        ...(digits.length >= 3 ? [{ phone: { contains: digits } }] : []),
      ];
    }
    const [rows, total] = await Promise.all([
      this.db.client.lead.findMany({
        where,
        orderBy: [{ followUpOn: { sort: 'asc', nulls: 'last' } }, { createdAt: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.db.client.lead.count({ where }),
    ]);
    return { items: rows.map(toLeadDto), page: query.page, pageSize: query.pageSize, total };
  }

  async get(id: string): Promise<LeadDto> {
    return toLeadDto(await this.find(id));
  }

  async create(input: LeadCreate): Promise<LeadDto> {
    const created = await this.db.client.lead.create({
      data: { ...input, followUpOn: followUp(input.followUpOn), gymId: this.db.gymId },
    });
    await this.audit.record({
      action: 'create',
      entity: 'Lead',
      entityId: created.id,
      after: created,
    });
    return toLeadDto(created);
  }

  async update(id: string, input: LeadUpdate): Promise<LeadDto> {
    const before = await this.find(id);
    if (before.memberId && input.status) {
      throw new ConflictException('This enquiry has joined; its status can no longer change');
    }
    const after = await this.db.client.lead.update({
      where: { id },
      data: { ...input, followUpOn: followUp(input.followUpOn) },
    });
    await this.audit.record({ action: 'update', entity: 'Lead', entityId: id, before, after });
    return toLeadDto(after);
  }

  /** Creates the member and marks the lead as joined, in one transaction. */
  async convert(id: string): Promise<MemberDto> {
    const gymId = this.db.gymId;
    const lead = await this.find(id);
    if (lead.memberId) throw new ConflictException('This enquiry is already a member');
    // Someone who is (or was) a member and enquired again must not become a second member.
    const existing = await this.db.client.member.findFirst({
      where: { phone: lead.phone, deletedAt: null },
      select: { memberCode: true },
    });
    if (existing) throw new ConflictException(`Already a member (${existing.memberCode})`);

    // Enquiry fields are looser than member fields (e.g. a 100-character name): check first.
    const [firstName = lead.name, ...rest] = lead.name.split(/\s+/);
    const parsed = memberCreateSchema.safeParse({
      firstName,
      lastName: rest.join(' '),
      phone: lead.phone,
      email: lead.email,
    });
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Edit the enquiry before converting it',
        issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }

    const member = await this.db.transaction(async (tx) => {
      const member = await this.members.createInTx(tx, parsed.data);
      // Only one conversion may win if two staff click at once.
      const claimed = await tx.lead.updateMany({
        where: { id, gymId, memberId: null },
        data: { status: 'WON', memberId: member.id, followUpOn: null },
      });
      if (claimed.count !== 1) throw new ConflictException('This enquiry is already a member');
      await this.audit.record(
        {
          action: 'convert',
          entity: 'Lead',
          entityId: id,
          before: lead,
          after: { memberId: member.id },
        },
        tx,
      );
      return member;
    });
    return toMemberDto(member);
  }

  private async find(id: string) {
    const lead = await this.db.client.lead.findFirst({ where: { id } });
    if (!lead) throw new NotFoundException('Enquiry not found');
    return lead;
  }
}
