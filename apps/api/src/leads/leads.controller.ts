import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  PERMISSIONS,
  leadCreateSchema,
  leadListQuerySchema,
  leadUpdateSchema,
  type LeadCreate,
  type LeadDto,
  type LeadListQuery,
  type LeadUpdate,
  type MemberDto,
  type Paginated,
} from '@fitflow/shared';
import { RequirePermissions } from '../auth/decorators';
import { ApiZodBody, ApiZodQuery, ZodPipe } from '../common/zod';
import { LeadsService } from './leads.service';

@ApiTags('leads')
@ApiBearerAuth()
@Controller('leads')
export class LeadsController {
  constructor(private readonly leads: LeadsService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.LEADS_READ)
  @ApiZodQuery(leadListQuerySchema)
  list(@Query(new ZodPipe(leadListQuerySchema)) query: LeadListQuery): Promise<Paginated<LeadDto>> {
    return this.leads.list(query);
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.LEADS_READ)
  get(@Param('id') id: string): Promise<LeadDto> {
    return this.leads.get(id);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.LEADS_WRITE)
  @ApiZodBody(leadCreateSchema)
  create(@Body(new ZodPipe(leadCreateSchema)) body: LeadCreate): Promise<LeadDto> {
    return this.leads.create(body);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.LEADS_WRITE)
  @ApiZodBody(leadUpdateSchema)
  update(
    @Param('id') id: string,
    @Body(new ZodPipe(leadUpdateSchema)) body: LeadUpdate,
  ): Promise<LeadDto> {
    return this.leads.update(id, body);
  }

  /** Converting creates a member, so it needs both permissions. */
  @Post(':id/convert')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.LEADS_WRITE, PERMISSIONS.MEMBERS_WRITE)
  convert(@Param('id') id: string): Promise<MemberDto> {
    return this.leads.convert(id);
  }
}
