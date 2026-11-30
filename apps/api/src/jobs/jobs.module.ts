import { Module } from '@nestjs/common';
import { DailyJobsService } from './daily-jobs.service';

@Module({
  providers: [DailyJobsService],
  exports: [DailyJobsService],
})
export class JobsModule {}
