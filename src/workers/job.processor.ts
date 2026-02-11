import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { JobRepository } from '../jobs/job.repository';
import { JobService } from '../jobs/job.service';
import { FailureClassification } from '../jobs/dto/job.dto';

@Injectable()
@Processor('main', { concurrency: 5 })
export class MainProcessor extends WorkerHost {
  private readonly logger = new Logger(MainProcessor.name);

  constructor(
    private jobRepo: JobRepository,
    private jobService: JobService,
  ) {
    super();
  }

  async process(job: Job): Promise<any> {
    this.logger.log(`Processing job ${job.id}`);

    const dbJob = await this.jobRepo.findByJobId(job.id!);
    if (!dbJob) {
      this.logger.error(`Job ${job.id} not found in database`);
      throw new Error('Job not found in database');
    }

    // Simulate processing with occasional failures
    const shouldFail = Math.random() < 0.3; // 30% failure rate for testing

    if (shouldFail) {
      const errorTypes = [
        new Error('Network timeout - transient'),
        new Error('Connection refused - transient'),
        new Error('Invalid payload format - permanent'),
        new Error('Resource not found - permanent'),
      ];
      const error = errorTypes[Math.floor(Math.random() * errorTypes.length)];
      
      const failureType = this.jobService.classifyFailure(error);
      this.logger.warn(`Job ${job.id} failed: ${error.message} (${failureType})`);

      // If permanent failure, don't retry
      if (failureType === FailureClassification.PERMANENT) {
        job.opts.attempts = 1; // Force immediate move to DLQ
      }

      throw error;
    }

    // Successful processing
    await new Promise(resolve => setTimeout(resolve, 1000));
    
    await this.jobRepo.updateStatus(dbJob.id, 'completed');
    
    this.logger.log(`Job ${job.id} completed successfully`);
    return { success: true, timestamp: new Date() };
  }

  async onFailed(job: Job, error: Error): Promise<void> {
    const dbJob = await this.jobRepo.findByJobId(job.id!);
    if (!dbJob) return;

    const failureType = this.jobService.classifyFailure(error);
    const attemptsExhausted = job.attemptsMade >= (job.opts.attempts || 3);

    if (attemptsExhausted) {
      this.logger.error(`Job ${job.id} exhausted retries, moving to DLQ`);
      
      // Move to DLQ
      await this.jobRepo.createDlqJob({
        originalJobId: job.id!,
        queueName: dbJob.queueName,
        payload: dbJob.payload,
        failureType,
        error: error.message,
        attempts: job.attemptsMade,
        requestId: dbJob.requestId ?? undefined,
        metadata: JSON.stringify({
          lastAttemptAt: new Date(),
          stackTrace: error.stack,
        }),
      });

      await this.jobRepo.moveToDlq(dbJob.id);
    } else {
      this.logger.warn(`Job ${job.id} failed (attempt ${job.attemptsMade}/${job.opts.attempts}), will retry`);
      
      await this.jobRepo.incrementAttempts(dbJob.id, failureType, error.message);
    }
  }
}
