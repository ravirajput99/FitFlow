import { Module } from '@nestjs/common';
import { ExercisesService } from './exercises.service';
import { MeasurementsService } from './measurements.service';
import { ProgramsService } from './programs.service';
import {
  ExercisesController,
  MeasurementsController,
  ProgramsController,
} from './training.controller';

@Module({
  controllers: [ExercisesController, ProgramsController, MeasurementsController],
  providers: [ExercisesService, ProgramsService, MeasurementsService],
  exports: [ProgramsService, MeasurementsService],
})
export class TrainingModule {}
