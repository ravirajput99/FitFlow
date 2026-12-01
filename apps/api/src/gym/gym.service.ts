import { Injectable, NotFoundException } from '@nestjs/common';
import type { Branch, Gym } from '@fitflow/db';
import {
  GSTIN_STATE_MISMATCH,
  gstinMatchesState,
  type BranchCreate,
  type BranchDto,
  type BranchUpdate,
  type GymDto,
  type GymSettingsUpdate,
} from '@fitflow/shared';
import { AuditService } from '../audit/audit.service';
import { fieldError } from '../common/zod';
import { TenantDbService } from '../prisma/tenant-db.service';

export function toGymDto(g: Gym): GymDto {
  return {
    id: g.id,
    slug: g.slug,
    name: g.name,
    legalName: g.legalName,
    gstin: g.gstin,
    gstStateCode: g.gstStateCode,
    phone: g.phone,
    email: g.email,
    address: g.address,
    city: g.city,
    state: g.state,
    pincode: g.pincode,
    logoUrl: g.logoUrl,
    invoicePrefix: g.invoicePrefix,
    memberCodePrefix: g.memberCodePrefix,
    openingHours: g.openingHours,
    timezone: g.timezone,
  };
}

export function toBranchDto(b: Branch): BranchDto {
  return {
    id: b.id,
    name: b.name,
    address: b.address,
    city: b.city,
    phone: b.phone,
    isActive: b.isActive,
  };
}

/** The caller's own gym profile and its branches. */
@Injectable()
export class GymService {
  constructor(
    private readonly db: TenantDbService,
    private readonly audit: AuditService,
  ) {}

  async get(): Promise<GymDto> {
    // Gym is the tenant row itself: always addressed by the caller's own gymId.
    return toGymDto(await this.db.client.gym.findUniqueOrThrow({ where: { id: this.db.gymId } }));
  }

  async update(input: GymSettingsUpdate): Promise<GymDto> {
    const id = this.db.gymId;
    const before = await this.db.client.gym.findUniqueOrThrow({ where: { id } });
    // Check the result, not just the request: a PATCH may send only one of the two fields.
    const gstin = input.gstin === undefined ? before.gstin : input.gstin;
    const state = input.gstStateCode === undefined ? before.gstStateCode : input.gstStateCode;
    if (!gstinMatchesState(gstin, state)) throw fieldError('gstin', GSTIN_STATE_MISMATCH);
    const after = await this.db.client.gym.update({ where: { id }, data: input });
    await this.audit.record({ action: 'update', entity: 'Gym', entityId: id, before, after });
    return toGymDto(after);
  }

  async listBranches(): Promise<BranchDto[]> {
    const rows = await this.db.client.branch.findMany({
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    });
    return rows.map(toBranchDto);
  }

  async createBranch(input: BranchCreate): Promise<BranchDto> {
    const created = await this.db.client.branch.create({
      data: { ...input, gymId: this.db.gymId },
    });
    await this.audit.record({
      action: 'create',
      entity: 'Branch',
      entityId: created.id,
      after: created,
    });
    return toBranchDto(created);
  }

  async updateBranch(id: string, input: BranchUpdate): Promise<BranchDto> {
    const before = await this.db.client.branch.findFirst({ where: { id } });
    if (!before) throw new NotFoundException('Branch not found');
    const after = await this.db.client.branch.update({ where: { id }, data: input });
    await this.audit.record({ action: 'update', entity: 'Branch', entityId: id, before, after });
    return toBranchDto(after);
  }
}
