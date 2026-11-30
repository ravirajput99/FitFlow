import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  PERMISSIONS,
  attendanceListQuerySchema,
  checkInSchema,
  type AttendanceListQuery,
  type CheckInDto,
  type CheckInInput,
  type CheckInResultDto,
  type Paginated,
} from '@fitflow/shared';
import { RequirePermissions } from '../auth/decorators';
import { ApiZodBody, ApiZodQuery, ZodPipe } from '../common/zod';
import { AttendanceService } from './attendance.service';

@ApiTags('attendance')
@ApiBearerAuth()
@Controller('attendance')
export class AttendanceController {
  constructor(private readonly attendance: AttendanceService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.ATTENDANCE_READ)
  @ApiZodQuery(attendanceListQuerySchema)
  list(
    @Query(new ZodPipe(attendanceListQuerySchema)) query: AttendanceListQuery,
  ): Promise<Paginated<CheckInDto>> {
    return this.attendance.list(query);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.ATTENDANCE_WRITE)
  @ApiZodBody(checkInSchema)
  checkIn(@Body(new ZodPipe(checkInSchema)) body: CheckInInput): Promise<CheckInResultDto> {
    return this.attendance.checkIn(body);
  }
}
