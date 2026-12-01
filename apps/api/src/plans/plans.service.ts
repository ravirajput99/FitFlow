import { Injectable, NotFoundException } from '@nestjs/common';
import type { Plan } from '@fitflow/db';
import type { PlanCreate, PlanDto, PlanListQuery, PlanUpdate } from '@fitflow/shared';
import { AuditService } from '../audit/audit.service';
import { fieldError } from '../common/zod';
import { TenantDbService } from '../prisma/tenant-db.service';

export function toPlanDto(p: Plan): PlanDto {
  return {
    id: p.id,
    kind: p.kind,
    sessions: p.sessions,
    name: p.name,
    description: p.description,
    durationDays: p.durationDays,
    pricePaise: p.pricePaise,
    joiningFeePaise: p.joiningFeePaise,
    taxRateBps: p.taxRateBps,
    sacCode: p.sacCode,
    isActive: p.isActive,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

/**
 * Membership plans a gym sells. Plans are never deleted (memberships keep pointing at
 * them); set isActive=false to stop selling one.
 */
@Injectable()
export class PlansService {
  constructor(
    private readonly db: TenantDbService,
    private readonly audit: AuditService,
  ) {}

  async list(query: PlanListQuery): Promise<PlanDto[]> {
    const rows = await this.db.client.plan.findMany({
      where: query.includeInactive === 'true' ? {} : { isActive: true },
      orderBy: [{ isActive: 'desc' }, { durationDays: 'asc' }, { name: 'asc' }],
    });
    return rows.map(toPlanDto);
  }

  async get(id: string): Promise<PlanDto> {
    return toPlanDto(await this.find(id));
  }

  async create(input: PlanCreate): Promise<PlanDto> {
    const created = await this.db.client.plan.create({ data: { ...input, gymId: this.db.gymId } });
    await this.audit.record({
      action: 'create',
      entity: 'Plan',
      entityId: created.id,
      after: created,
    });
    return toPlanDto(created);
  }

  async update(id: string, input: PlanUpdate): Promise<PlanDto> {
    const before = await this.find(id);
    // A PT plan always has sessions; a membership plan never does (also a DB check).
    if (before.kind === 'PT' && input.sessions === null) {
      throw fieldError('sessions', 'How many sessions are in the package?');
    }
    if (before.kind === 'MEMBERSHIP' && input.sessions) {
      throw fieldError('sessions', 'Only personal-training plans have sessions');
    }
    // Only `description` (and a membership plan's empty `sessions`) can be null.
    const after = await this.db.client.plan.update({ where: { id }, data: input });
    await this.audit.record({ action: 'update', entity: 'Plan', entityId: id, before, after });
    return toPlanDto(after);
  }

  private async find(id: string) {
    const plan = await this.db.client.plan.findFirst({ where: { id } });
    if (!plan) throw new NotFoundException('Plan not found');
    return plan;
  }
}
