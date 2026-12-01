import { Injectable, NotFoundException } from '@nestjs/common';
import type { Exercise, Prisma } from '@fitflow/db';
import {
  STARTER_EXERCISES,
  type ExerciseCreate,
  type ExerciseDto,
  type ExerciseListQuery,
  type ExerciseUpdate,
  type Paginated,
} from '@fitflow/shared';
import { AuditService } from '../audit/audit.service';
import { TenantDbService } from '../prisma/tenant-db.service';

const toExerciseDto = (e: Exercise): ExerciseDto => ({
  id: e.id,
  name: e.name,
  muscleGroup: e.muscleGroup,
  equipment: e.equipment,
  instructions: e.instructions,
  videoUrl: e.videoUrl,
  isActive: e.isActive,
});

/** The gym's exercise library. Exercises are retired, never deleted: plans refer to them. */
@Injectable()
export class ExercisesService {
  constructor(
    private readonly db: TenantDbService,
    private readonly audit: AuditService,
  ) {}

  async list(query: ExerciseListQuery): Promise<Paginated<ExerciseDto>> {
    const where: Prisma.ExerciseWhereInput = {
      ...(query.status !== 'all' && { isActive: query.status === 'active' }),
      ...(query.muscleGroup && { muscleGroup: query.muscleGroup }),
      ...(query.search && { name: { contains: query.search, mode: 'insensitive' } }),
    };
    const [rows, total] = await Promise.all([
      this.db.client.exercise.findMany({
        where,
        orderBy: [{ muscleGroup: 'asc' }, { name: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.db.client.exercise.count({ where }),
    ]);
    return { items: rows.map(toExerciseDto), page: query.page, pageSize: query.pageSize, total };
  }

  async create(input: ExerciseCreate): Promise<ExerciseDto> {
    const created = await this.db.client.exercise.create({
      data: { ...input, gymId: this.db.gymId },
    });
    await this.audit.record({
      action: 'create',
      entity: 'Exercise',
      entityId: created.id,
      after: created,
    });
    return toExerciseDto(created);
  }

  async update(id: string, input: ExerciseUpdate): Promise<ExerciseDto> {
    const before = await this.db.client.exercise.findFirst({ where: { id } });
    if (!before) throw new NotFoundException('Exercise not found');
    const after = await this.db.client.exercise.update({ where: { id }, data: input });
    await this.audit.record({ action: 'update', entity: 'Exercise', entityId: id, before, after });
    return toExerciseDto(after);
  }

  /** Adds the common exercises the gym doesn't have yet (by name). Safe to click twice. */
  async addStarter(): Promise<{ added: number }> {
    const gymId = this.db.gymId;
    const { count } = await this.db.client.exercise.createMany({
      data: STARTER_EXERCISES.map((e) => ({ ...e, gymId })),
      skipDuplicates: true,
    });
    await this.audit.record({ action: 'import', entity: 'Exercise', after: { added: count } });
    return { added: count };
  }
}
