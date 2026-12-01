import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  PERMISSIONS,
  membershipCancelSchema,
  membershipCreateSchema,
  membershipFreezeSchema,
  membershipListQuerySchema,
  ptSessionCreateSchema,
  type MembershipCancel,
  type MembershipCreate,
  type MembershipDto,
  type MembershipFreeze,
  type MembershipListQuery,
  type Paginated,
  type PtSessionCreate,
  type PtSessionDto,
} from '@fitflow/shared';
import { RequirePermissions } from '../auth/decorators';
import { ApiZodBody, ApiZodQuery, ZodPipe } from '../common/zod';
import { MembershipsService } from './memberships.service';

@ApiTags('memberships')
@ApiBearerAuth()
@Controller('memberships')
export class MembershipsController {
  constructor(private readonly memberships: MembershipsService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.MEMBERSHIPS_READ)
  @ApiZodQuery(membershipListQuerySchema)
  list(
    @Query(new ZodPipe(membershipListQuerySchema)) query: MembershipListQuery,
  ): Promise<Paginated<MembershipDto>> {
    return this.memberships.list(query);
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.MEMBERSHIPS_READ)
  get(@Param('id') id: string): Promise<MembershipDto> {
    return this.memberships.get(id);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.MEMBERSHIPS_WRITE)
  @ApiZodBody(membershipCreateSchema)
  create(
    @Body(new ZodPipe(membershipCreateSchema)) body: MembershipCreate,
  ): Promise<MembershipDto> {
    return this.memberships.create(body);
  }

  @Post(':id/freeze')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.MEMBERSHIPS_WRITE)
  @ApiZodBody(membershipFreezeSchema)
  freeze(
    @Param('id') id: string,
    @Body(new ZodPipe(membershipFreezeSchema)) body: MembershipFreeze,
  ): Promise<MembershipDto> {
    return this.memberships.freeze(id, body);
  }

  @Post(':id/unfreeze')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.MEMBERSHIPS_WRITE)
  unfreeze(@Param('id') id: string): Promise<MembershipDto> {
    return this.memberships.unfreeze(id);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.MEMBERSHIPS_WRITE)
  @ApiZodBody(membershipCancelSchema)
  cancel(
    @Param('id') id: string,
    @Body(new ZodPipe(membershipCancelSchema)) body: MembershipCancel,
  ): Promise<MembershipDto> {
    return this.memberships.cancel(id, body);
  }

  @Get(':id/sessions')
  @RequirePermissions(PERMISSIONS.MEMBERSHIPS_READ)
  ptSessions(@Param('id') id: string): Promise<PtSessionDto[]> {
    return this.memberships.ptSessions(id);
  }

  /** Personal-training sessions are logged by trainers (training.write). */
  @Post(':id/sessions')
  @RequirePermissions(PERMISSIONS.TRAINING_WRITE)
  @ApiZodBody(ptSessionCreateSchema)
  logPtSession(
    @Param('id') id: string,
    @Body(new ZodPipe(ptSessionCreateSchema)) body: PtSessionCreate,
  ): Promise<MembershipDto> {
    return this.memberships.logPtSession(id, body);
  }

  @Delete('sessions/:sessionId')
  @RequirePermissions(PERMISSIONS.TRAINING_WRITE)
  removePtSession(@Param('sessionId') sessionId: string): Promise<MembershipDto> {
    return this.memberships.removePtSession(sessionId);
  }
}
