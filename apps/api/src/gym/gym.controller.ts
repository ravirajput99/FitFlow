import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  PERMISSIONS,
  branchCreateSchema,
  branchUpdateSchema,
  gymSettingsUpdateSchema,
  type BranchCreate,
  type BranchDto,
  type BranchUpdate,
  type GymDto,
  type GymSettingsUpdate,
} from '@fitflow/shared';
import { RequirePermissions } from '../auth/decorators';
import { ApiZodBody, ZodPipe } from '../common/zod';
import { GymService } from './gym.service';

/**
 * Reads need only a gym login (staff and members see the gym's name, address, hours,
 * and branches); changes need settings.manage.
 */
@ApiTags('gym')
@ApiBearerAuth()
@Controller()
export class GymController {
  constructor(private readonly gym: GymService) {}

  @Get('gym')
  get(): Promise<GymDto> {
    return this.gym.get();
  }

  @Patch('gym')
  @RequirePermissions(PERMISSIONS.SETTINGS_MANAGE)
  @ApiZodBody(gymSettingsUpdateSchema)
  update(@Body(new ZodPipe(gymSettingsUpdateSchema)) body: GymSettingsUpdate): Promise<GymDto> {
    return this.gym.update(body);
  }

  @Get('branches')
  listBranches(): Promise<BranchDto[]> {
    return this.gym.listBranches();
  }

  @Post('branches')
  @RequirePermissions(PERMISSIONS.SETTINGS_MANAGE)
  @ApiZodBody(branchCreateSchema)
  createBranch(@Body(new ZodPipe(branchCreateSchema)) body: BranchCreate): Promise<BranchDto> {
    return this.gym.createBranch(body);
  }

  @Patch('branches/:id')
  @RequirePermissions(PERMISSIONS.SETTINGS_MANAGE)
  @ApiZodBody(branchUpdateSchema)
  updateBranch(
    @Param('id') id: string,
    @Body(new ZodPipe(branchUpdateSchema)) body: BranchUpdate,
  ): Promise<BranchDto> {
    return this.gym.updateBranch(id, body);
  }
}
