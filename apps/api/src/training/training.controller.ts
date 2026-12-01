import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  PERMISSIONS,
  exerciseCreateSchema,
  exerciseListQuerySchema,
  exerciseUpdateSchema,
  measurementCreateSchema,
  programCreateSchema,
  programListQuerySchema,
  programUpdateSchema,
  type ExerciseCreate,
  type ExerciseDto,
  type ExerciseListQuery,
  type ExerciseUpdate,
  type MeasurementCreate,
  type MeasurementDto,
  type Paginated,
  type ProgramCreate,
  type ProgramDto,
  type ProgramListQuery,
  type ProgramUpdate,
} from '@fitflow/shared';
import { RequirePermissions } from '../auth/decorators';
import { ApiZodBody, ApiZodQuery, ZodPipe } from '../common/zod';
import { ExercisesService } from './exercises.service';
import { MeasurementsService } from './measurements.service';
import { ProgramsService } from './programs.service';

const READ = PERMISSIONS.TRAINING_READ;
const WRITE = PERMISSIONS.TRAINING_WRITE;

@ApiTags('training')
@ApiBearerAuth()
@Controller('exercises')
export class ExercisesController {
  constructor(private readonly exercises: ExercisesService) {}

  @Get()
  @RequirePermissions(READ)
  @ApiZodQuery(exerciseListQuerySchema)
  list(
    @Query(new ZodPipe(exerciseListQuerySchema)) query: ExerciseListQuery,
  ): Promise<Paginated<ExerciseDto>> {
    return this.exercises.list(query);
  }

  @Post()
  @RequirePermissions(WRITE)
  @ApiZodBody(exerciseCreateSchema)
  create(@Body(new ZodPipe(exerciseCreateSchema)) body: ExerciseCreate): Promise<ExerciseDto> {
    return this.exercises.create(body);
  }

  @Post('starter')
  @RequirePermissions(WRITE)
  @HttpCode(HttpStatus.OK)
  addStarter(): Promise<{ added: number }> {
    return this.exercises.addStarter();
  }

  @Patch(':id')
  @RequirePermissions(WRITE)
  @ApiZodBody(exerciseUpdateSchema)
  update(
    @Param('id') id: string,
    @Body(new ZodPipe(exerciseUpdateSchema)) body: ExerciseUpdate,
  ): Promise<ExerciseDto> {
    return this.exercises.update(id, body);
  }
}

@ApiTags('training')
@ApiBearerAuth()
@Controller('programs')
export class ProgramsController {
  constructor(private readonly programs: ProgramsService) {}

  @Get()
  @RequirePermissions(READ)
  @ApiZodQuery(programListQuerySchema)
  list(
    @Query(new ZodPipe(programListQuerySchema)) query: ProgramListQuery,
  ): Promise<Paginated<ProgramDto>> {
    return this.programs.list(query);
  }

  @Get(':id')
  @RequirePermissions(READ)
  get(@Param('id') id: string): Promise<ProgramDto> {
    return this.programs.get(id);
  }

  @Post()
  @RequirePermissions(WRITE)
  @ApiZodBody(programCreateSchema)
  create(@Body(new ZodPipe(programCreateSchema)) body: ProgramCreate): Promise<ProgramDto> {
    return this.programs.create(body);
  }

  @Put(':id')
  @RequirePermissions(WRITE)
  @ApiZodBody(programUpdateSchema)
  update(
    @Param('id') id: string,
    @Body(new ZodPipe(programUpdateSchema)) body: ProgramUpdate,
  ): Promise<ProgramDto> {
    return this.programs.update(id, body);
  }

  @Delete(':id')
  @RequirePermissions(WRITE)
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id') id: string): Promise<void> {
    return this.programs.remove(id);
  }
}

@ApiTags('training')
@ApiBearerAuth()
@Controller()
export class MeasurementsController {
  constructor(private readonly measurements: MeasurementsService) {}

  @Get('members/:memberId/measurements')
  @RequirePermissions(READ)
  list(@Param('memberId') memberId: string): Promise<MeasurementDto[]> {
    return this.measurements.list(memberId);
  }

  @Post('members/:memberId/measurements')
  @RequirePermissions(WRITE)
  @ApiZodBody(measurementCreateSchema)
  create(
    @Param('memberId') memberId: string,
    @Body(new ZodPipe(measurementCreateSchema)) body: MeasurementCreate,
  ): Promise<MeasurementDto> {
    return this.measurements.create(memberId, body);
  }

  @Delete('measurements/:id')
  @RequirePermissions(WRITE)
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id') id: string): Promise<void> {
    return this.measurements.remove(id);
  }
}
