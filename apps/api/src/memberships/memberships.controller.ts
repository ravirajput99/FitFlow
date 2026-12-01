import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  PERMISSIONS,
  membershipCancelSchema,
  membershipCreateSchema,
  membershipFreezeSchema,
  membershipListQuerySchema,
  type MembershipCancel,
  type MembershipCreate,
  type MembershipDto,
  type MembershipFreeze,
  type MembershipListQuery,
  type Paginated,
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
}
