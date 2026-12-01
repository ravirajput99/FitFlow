import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { AttendanceModule } from './attendance/attendance.module';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { ClassesModule } from './classes/classes.module';
import { PrismaExceptionFilter } from './common/prisma-exception.filter';
import { env } from './config/env';
import { GymModule } from './gym/gym.module';
import { HealthController } from './health/health.controller';
import { JobsModule } from './jobs/jobs.module';
import { LeadsModule } from './leads/leads.module';
import { MeModule } from './me/me.module';
import { MembersModule } from './members/members.module';
import { MembershipsModule } from './memberships/memberships.module';
import { NotificationsModule } from './notifications/notifications.module';
import { PlansModule } from './plans/plans.module';
import { PrismaModule } from './prisma/prisma.module';
import { ReportsModule } from './reports/reports.module';
import { StaffModule } from './staff/staff.module';
import { TrainingModule } from './training/training.module';

@Module({
  imports: [
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: env().API_RATE_LIMIT }]),
    PrismaModule,
    AuditModule,
    AuthModule,
    MembersModule,
    GymModule,
    PlansModule,
    MembershipsModule,
    AttendanceModule,
    LeadsModule,
    ReportsModule,
    NotificationsModule,
    JobsModule,
    StaffModule,
    TrainingModule,
    ClassesModule,
    MeModule,
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_FILTER, useClass: PrismaExceptionFilter }],
})
export class AppModule {}
