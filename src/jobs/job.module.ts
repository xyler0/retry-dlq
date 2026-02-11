import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { JobController } from './job.controller';
import { JobService } from './job.service';
import { JobRepository } from './job.repository';
import { MainProcessor } from '../workers/job.processor';

@Module({
  imports: [
    BullModule.registerQueue(
      { name: 'main' },
      { name: 'dlq' },
    ),
  ],
  controllers: [JobController],
  providers: [JobService, JobRepository, MainProcessor],
})
export class JobModule {}
