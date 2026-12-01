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
  bookingCreateSchema,
  classCreateSchema,
  classUpdateSchema,
  scheduleQuerySchema,
  type BookingCreate,
  type ClassBookingDto,
  type ClassCreate,
  type ClassDto,
  type ClassSessionDto,
  type ClassUpdate,
  type ScheduleQuery,
} from '@fitflow/shared';
import { RequirePermissions } from '../auth/decorators';
import { ApiZodBody, ApiZodQuery, ZodPipe, fieldError } from '../common/zod';
import { ClassesService } from './classes.service';

@ApiTags('classes')
@ApiBearerAuth()
@Controller()
export class ClassesController {
  constructor(private readonly classes: ClassesService) {}

  @Get('classes')
  @RequirePermissions(PERMISSIONS.CLASSES_READ)
  list(): Promise<ClassDto[]> {
    return this.classes.list();
  }

  @Get('classes/schedule')
  @RequirePermissions(PERMISSIONS.CLASSES_READ)
  @ApiZodQuery(scheduleQuerySchema)
  schedule(
    @Query(new ZodPipe(scheduleQuerySchema)) query: ScheduleQuery,
  ): Promise<ClassSessionDto[]> {
    return this.classes.schedule(query.date);
  }

  @Post('classes')
  @RequirePermissions(PERMISSIONS.CLASSES_WRITE)
  @ApiZodBody(classCreateSchema)
  create(@Body(new ZodPipe(classCreateSchema)) body: ClassCreate): Promise<ClassDto> {
    return this.classes.create(body);
  }

  @Patch('classes/:id')
  @RequirePermissions(PERMISSIONS.CLASSES_WRITE)
  @ApiZodBody(classUpdateSchema)
  update(
    @Param('id') id: string,
    @Body(new ZodPipe(classUpdateSchema)) body: ClassUpdate,
  ): Promise<ClassDto> {
    return this.classes.update(id, body);
  }

  @Get('classes/:id/bookings')
  @RequirePermissions(PERMISSIONS.CLASSES_READ)
  @ApiZodQuery(bookingCreateSchema.pick({ date: true }))
  roster(
    @Param('id') id: string,
    @Query(new ZodPipe(bookingCreateSchema.pick({ date: true }))) query: { date: string },
  ): Promise<ClassBookingDto[]> {
    return this.classes.roster(id, query.date);
  }

  @Post('classes/:id/bookings')
  @RequirePermissions(PERMISSIONS.CLASSES_WRITE)
  @ApiZodBody(bookingCreateSchema)
  book(
    @Param('id') id: string,
    @Body(new ZodPipe(bookingCreateSchema)) body: BookingCreate,
  ): Promise<ClassBookingDto> {
    if (!body.memberId) throw fieldError('memberId', 'Choose a member');
    return this.classes.book(id, body.memberId, body.date);
  }

  @Post('class-bookings/:id/cancel')
  @RequirePermissions(PERMISSIONS.CLASSES_WRITE)
  @HttpCode(HttpStatus.OK)
  cancel(@Param('id') id: string): Promise<ClassBookingDto> {
    return this.classes.cancel(id);
  }
}
