import { Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma, Program } from '@fitflow/db';
import type {
  DietContentDto,
  Paginated,
  ProgramCreate,
  ProgramDto,
  ProgramListQuery,
  ProgramUpdate,
  WorkoutContentDto,
} from '@fitflow/shared';
import { AuditService } from '../audit/audit.service';
import { currentContext } from '../common/request-context';
import { fieldError } from '../common/zod';
import { TenantDbService } from '../prisma/tenant-db.service';

const WITH_AUTHOR = { createdBy: { select: { name: true } } } as const;
type ProgramRow = Program & { createdBy: { name: string } | null };
type WorkoutInput = Extract<ProgramUpdate, { kind: 'WORKOUT' }>['content'];

function toProgramDto(p: ProgramRow): ProgramDto {
  const base = {
    id: p.id,
    name: p.name,
    notes: p.notes,
    memberId: p.memberId,
    isActive: p.isActive,
    createdByName: p.createdBy?.name ?? null,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
  // `content` was validated by the shared schema for this kind when it was saved.
  return p.kind === 'WORKOUT'
    ? { ...base, kind: 'WORKOUT', content: p.content as unknown as WorkoutContentDto }
    : { ...base, kind: 'DIET', content: p.content as unknown as DietContentDto };
}

/** Workout and diet plans: templates (no member) and each member's current plan. */
@Injectable()
export class ProgramsService {
  constructor(
    private readonly db: TenantDbService,
    private readonly audit: AuditService,
  ) {}

  async list(query: ProgramListQuery): Promise<Paginated<ProgramDto>> {
    const where: Prisma.ProgramWhereInput = {
      memberId: query.memberId ?? null,
      ...(query.kind && { kind: query.kind }),
    };
    const [rows, total] = await Promise.all([
      this.db.client.program.findMany({
        where,
        include: WITH_AUTHOR,
        orderBy: query.memberId ? [{ isActive: 'desc' }, { createdAt: 'desc' }] : { name: 'asc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.db.client.program.count({ where }),
    ]);
    return { items: rows.map(toProgramDto), page: query.page, pageSize: query.pageSize, total };
  }

  async get(id: string): Promise<ProgramDto> {
    return toProgramDto(await this.find(id));
  }

  /** The member's current workout and diet (for the member app). */
  async current(
    memberId: string,
  ): Promise<{ workout: ProgramDto | null; diet: ProgramDto | null }> {
    const rows = await this.db.client.program.findMany({
      where: { memberId, isActive: true },
      include: WITH_AUTHOR,
      orderBy: { createdAt: 'desc' },
    });
    const latest = (kind: Program['kind']) => rows.find((r) => r.kind === kind);
    const workout = latest('WORKOUT');
    const diet = latest('DIET');
    return {
      workout: workout ? toProgramDto(workout) : null,
      diet: diet ? toProgramDto(diet) : null,
    };
  }

  /** With a member: becomes their plan of that kind, and the previous one is kept as history. */
  async create(input: ProgramCreate): Promise<ProgramDto> {
    const gymId = this.db.gymId;
    if (input.memberId) {
      const member = await this.db.client.member.findFirst({
        where: { id: input.memberId, deletedAt: null },
      });
      if (!member) throw fieldError('memberId', 'Member not found');
    }
    const content = await this.storedContent(input);
    const created = await this.db.transaction(async (tx) => {
      if (input.memberId) {
        await tx.program.updateMany({
          where: { gymId, memberId: input.memberId, kind: input.kind, isActive: true },
          data: { isActive: false },
        });
      }
      const program = await tx.program.create({
        data: {
          gymId,
          kind: input.kind,
          name: input.name,
          notes: input.notes,
          memberId: input.memberId,
          content,
          createdById: currentContext().userId,
        },
        include: WITH_AUTHOR,
      });
      await this.audit.record(
        { action: 'create', entity: 'Program', entityId: program.id, after: program },
        tx,
      );
      return program;
    });
    return toProgramDto(created);
  }

  async update(id: string, input: ProgramUpdate): Promise<ProgramDto> {
    const before = await this.find(id);
    if (before.kind !== input.kind) throw fieldError('kind', 'A plan cannot change its kind');
    const after = await this.db.client.program.update({
      where: { id },
      data: {
        name: input.name,
        notes: input.notes ?? null,
        content: await this.storedContent(input),
      },
      include: WITH_AUTHOR,
    });
    await this.audit.record({ action: 'update', entity: 'Program', entityId: id, before, after });
    return toProgramDto(after);
  }

  async remove(id: string): Promise<void> {
    const before = await this.find(id);
    await this.db.client.program.delete({ where: { id } });
    await this.audit.record({ action: 'delete', entity: 'Program', entityId: id, before });
  }

  private async find(id: string): Promise<ProgramRow> {
    const program = await this.db.client.program.findFirst({ where: { id }, include: WITH_AUTHOR });
    if (!program) throw new NotFoundException('Plan not found');
    return program;
  }

  /** Workouts get each exercise's name copied in; the IDs must be this gym's exercises. */
  private async storedContent(input: ProgramUpdate): Promise<Prisma.InputJsonValue> {
    if (input.kind === 'DIET') return input.content;
    return this.withExerciseNames(input.content);
  }

  private async withExerciseNames(content: WorkoutInput): Promise<Prisma.InputJsonValue> {
    const ids = [...new Set(content.days.flatMap((d) => d.exercises.map((e) => e.exerciseId)))];
    const found = await this.db.client.exercise.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true },
    });
    const names = new Map(found.map((e) => [e.id, e.name]));
    const days: WorkoutContentDto['days'] = content.days.map((day, d) => ({
      name: day.name,
      exercises: day.exercises.map((e, i) => {
        const name = names.get(e.exerciseId);
        if (!name) {
          throw fieldError(`content.days.${d}.exercises.${i}.exerciseId`, 'Unknown exercise');
        }
        return { ...e, name };
      }),
    }));
    return { days } as Prisma.InputJsonValue;
  }
}
