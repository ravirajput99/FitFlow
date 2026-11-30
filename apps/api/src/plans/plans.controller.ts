import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  PERMISSIONS,
  planCreateSchema,
  planListQuerySchema,
  planUpdateSchema,
  type PlanCreate,
  type PlanDto,
  type PlanListQuery,
  type PlanUpdate,
} from '@fitflow/shared';
import { RequirePermissions } from '../auth/decorators';
import { ApiZodBody, ApiZodQuery, ZodPipe } from '../common/zod';
import { PlansService } from './plans.service';

@ApiTags('plans')
@ApiBearerAuth()
@Controller('plans')
export class PlansController {
  constructor(private readonly plans: PlansService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.PLANS_READ)
  @ApiZodQuery(planListQuerySchema)
  list(@Query(new ZodPipe(planListQuerySchema)) query: PlanListQuery): Promise<PlanDto[]> {
    return this.plans.list(query);
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.PLANS_READ)
  get(@Param('id') id: string): Promise<PlanDto> {
    return this.plans.get(id);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.PLANS_WRITE)
  @ApiZodBody(planCreateSchema)
  create(@Body(new ZodPipe(planCreateSchema)) body: PlanCreate): Promise<PlanDto> {
    return this.plans.create(body);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.PLANS_WRITE)
  @ApiZodBody(planUpdateSchema)
  update(
    @Param('id') id: string,
    @Body(new ZodPipe(planUpdateSchema)) body: PlanUpdate,
  ): Promise<PlanDto> {
    return this.plans.update(id, body);
  }
}
