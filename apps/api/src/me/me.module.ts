import { Module } from '@nestjs/common';
import { ClassesModule } from '../classes/classes.module';
import { TrainingModule } from '../training/training.module';
import { MeController } from './me.controller';
import { MeService } from './me.service';

@Module({
  imports: [TrainingModule, ClassesModule],
  controllers: [MeController],
  providers: [MeService],
  exports: [MeService],
})
export class MeModule {}
