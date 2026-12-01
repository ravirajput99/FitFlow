import { Injectable, NotFoundException } from '@nestjs/common';
import type { Measurement } from '@fitflow/db';
import {
  MEASUREMENT_FIELDS,
  bmi,
  fromDateOnly,
  toDateOnly,
  type MeasurementCreate,
  type MeasurementDto,
} from '@fitflow/shared';
import { AuditService } from '../audit/audit.service';
import { currentContext } from '../common/request-context';
import { fieldError } from '../common/zod';
import { TenantDbService } from '../prisma/tenant-db.service';

type MeasurementRow = Measurement & { recordedBy: { name: string } | null };

/** Newest first. BMI uses the latest height recorded on or before each row. */
export function toMeasurementDtos(rowsOldestFirst: MeasurementRow[]): MeasurementDto[] {
  let height: number | null = null;
  return rowsOldestFirst
    .map((m) => {
      height = m.heightCm ?? height;
      const values = Object.fromEntries(MEASUREMENT_FIELDS.map((f) => [f, m[f]]));
      return {
        id: m.id,
        memberId: m.memberId,
        date: toDateOnly(m.date),
        ...(values as Record<(typeof MEASUREMENT_FIELDS)[number], number | null>),
        bmi: m.weightKg && height ? bmi(m.weightKg, height) : null,
        notes: m.notes,
        recordedByName: m.recordedBy?.name ?? null,
      };
    })
    .reverse();
}

const WITH_RECORDER = { recordedBy: { select: { name: true } } } as const;

/** Body measurements (progress). Wrong entries are deleted and entered again. */
@Injectable()
export class MeasurementsService {
  constructor(
    private readonly db: TenantDbService,
    private readonly audit: AuditService,
  ) {}

  // shortcut: the latest 200 entries (years of monthly checks); page it if gyms log daily.
  async list(memberId: string): Promise<MeasurementDto[]> {
    await this.member(memberId, false);
    const rows = await this.db.client.measurement.findMany({
      where: { memberId },
      include: WITH_RECORDER,
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      take: 200,
    });
    return toMeasurementDtos(rows.reverse());
  }

  async create(memberId: string, input: MeasurementCreate): Promise<MeasurementDto> {
    await this.member(memberId, true);
    const today = await this.db.today();
    const date = input.date ?? today;
    if (date > today) throw fieldError('date', 'Date cannot be in the future');
    const { date: _date, ...values } = input;
    const created = await this.db.client.measurement.create({
      data: {
        ...values,
        gymId: this.db.gymId,
        memberId,
        date: fromDateOnly(date),
        recordedById: currentContext().userId,
      },
      include: WITH_RECORDER,
    });
    await this.audit.record({
      action: 'create',
      entity: 'Measurement',
      entityId: created.id,
      after: created,
    });
    // BMI needs the latest height, which may be on an earlier entry.
    return (await this.list(memberId)).find((m) => m.id === created.id)!;
  }

  async remove(id: string): Promise<void> {
    const before = await this.db.client.measurement.findFirst({ where: { id } });
    if (!before) throw new NotFoundException('Measurement not found');
    await this.db.client.measurement.delete({ where: { id } });
    await this.audit.record({ action: 'delete', entity: 'Measurement', entityId: id, before });
  }

  /** Removed members keep their history (read-only). */
  private async member(id: string, mustBeActive: boolean) {
    const member = await this.db.client.member.findFirst({
      where: { id, ...(mustBeActive && { deletedAt: null }) },
      select: { id: true },
    });
    if (!member) throw new NotFoundException('Member not found');
  }
}
