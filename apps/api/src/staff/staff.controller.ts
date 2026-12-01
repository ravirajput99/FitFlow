import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  PERMISSIONS,
  staffCreateSchema,
  staffUpdateSchema,
  type StaffCreate,
  type StaffDto,
  type StaffUpdate,
  type TrainerOption,
} from '@fitflow/shared';
import { RequirePermissions } from '../auth/decorators';
import { ApiZodBody, ZodPipe } from '../common/zod';
import { StaffService } from './staff.service';

@ApiTags('staff')
@ApiBearerAuth()
@Controller('staff')
export class StaffController {
  constructor(private readonly staff: StaffService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.STAFF_READ)
  list(): Promise<StaffDto[]> {
    return this.staff.list();
  }

  /** Names only, for pickers on member, membership and class screens. */
  @Get('trainers')
  @RequirePermissions(PERMISSIONS.MEMBERS_READ)
  trainers(): Promise<TrainerOption[]> {
    return this.staff.trainers();
  }

  @Post()
  @RequirePermissions(PERMISSIONS.STAFF_WRITE)
  @ApiZodBody(staffCreateSchema)
  create(@Body(new ZodPipe(staffCreateSchema)) body: StaffCreate): Promise<StaffDto> {
    return this.staff.create(body);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.STAFF_WRITE)
  @ApiZodBody(staffUpdateSchema)
  update(
    @Param('id') id: string,
    @Body(new ZodPipe(staffUpdateSchema)) body: StaffUpdate,
  ): Promise<StaffDto> {
    return this.staff.update(id, body);
  }
}
