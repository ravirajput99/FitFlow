import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  bookingCreateSchema,
  scheduleQuerySchema,
  type BookingCreate,
  type CheckInCodeDto,
  type ClassBookingDto,
  type ClassSessionDto,
  type MeasurementDto,
  type MemberHomeDto,
  type ProgramDto,
  type ScheduleQuery,
} from '@fitflow/shared';
import { ApiZodBody, ApiZodQuery, ZodPipe } from '../common/zod';
import { MeService } from './me.service';

/** Member app. No @RequirePermissions: MeService allows only the caller's own member record. */
@ApiTags('member app')
@ApiBearerAuth()
@Controller('me')
export class MeController {
  constructor(private readonly me: MeService) {}

  @Get('home')
  home(): Promise<MemberHomeDto> {
    return this.me.home();
  }

  @Get('plans')
  plans(): Promise<{ workout: ProgramDto | null; diet: ProgramDto | null }> {
    return this.me.plans();
  }

  @Get('progress')
  progress(): Promise<MeasurementDto[]> {
    return this.me.progress();
  }

  @Get('classes')
  @ApiZodQuery(scheduleQuerySchema)
  classes(
    @Query(new ZodPipe(scheduleQuerySchema)) query: ScheduleQuery,
  ): Promise<ClassSessionDto[]> {
    return this.me.classSchedule(query.date);
  }

  /** Books the caller; a memberId in the body is ignored. */
  @Post('classes/:id/book')
  @ApiZodBody(bookingCreateSchema.pick({ date: true }))
  book(
    @Param('id') id: string,
    @Body(new ZodPipe(bookingCreateSchema.pick({ date: true }))) body: Pick<BookingCreate, 'date'>,
  ): Promise<ClassBookingDto> {
    return this.me.bookClass(id, body.date);
  }

  @Post('class-bookings/:id/cancel')
  @HttpCode(HttpStatus.OK)
  cancelBooking(@Param('id') id: string): Promise<ClassBookingDto> {
    return this.me.cancelBooking(id);
  }

  @Get('check-in-code')
  checkInCode(): Promise<CheckInCodeDto> {
    return this.me.checkInCode();
  }
}
