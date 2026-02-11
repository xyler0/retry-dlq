import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { ConfigService } from '@nestjs/config';
import { JobRepository } from './job.repository';
import { EnqueueJobDto, JobStatusDto, DlqJobDto, RequeueJobDto, FailureClassification } from './dto/job.dto';

@Injectable()
export class JobService {
  private readonly maxRetries: number;
  private readonly baseDelay: number;

  constructor(
    @InjectQueue('main') private mainQueue: Queue,
    @InjectQueue('dlq') private dlqQueue: Queue,
    private jobRepo: JobRepository,
    private config: ConfigService,
  ) {
    const maxRetries = Number(this.config.get('MAX_RETRY_ATTEMPTS', 3));
    const baseDelay = Number(this.config.get('RETRY_BASE_DELAY', 1000));
    this.maxRetries = Number.isFinite(maxRetries) ? maxRetries : 3;
    this.baseDelay = Number.isFinite(baseDelay) ? baseDelay : 1000;
  }

  async enqueueJob(dto: EnqueueJobDto): Promise<JobStatusDto> {
    // Add to BullMQ with retry policy
    const job = await this.mainQueue.add(
      dto.queueName,
      dto.payload,
      {
        attempts: this.maxRetries,
        backoff: {
          type: 'exponential',
          delay: this.baseDelay,
        },
        removeOnComplete: false,
        removeOnFail: false,
      }
    );

    // Track in database
    const dbJob = await this.jobRepo.createJob({
      jobId: job.id!,
      queueName: dto.queueName,
      payload: JSON.stringify(dto.payload),
      requestId: dto.requestId,
      maxAttempts: this.maxRetries,
    });

    return this.mapToJobStatusDto(dbJob);
  }

  async getJobStatus(id: string): Promise<JobStatusDto> {
    const job = await this.jobRepo.findById(id);
    if (!job) {
      throw new NotFoundException('Job not found');
    }
    return this.mapToJobStatusDto(job);
  }

  async getDlqJobs(queueName?: string): Promise<DlqJobDto[]> {
    const dlqJobs = await this.jobRepo.findDlqJobs(queueName);
    return dlqJobs.map(job => this.mapToDlqJobDto(job));
  }

  async requeueFromDlq(dto: RequeueJobDto): Promise<JobStatusDto> {
    const dlqJob = await this.jobRepo.findDlqJobById(dto.dlqJobId);
    if (!dlqJob) {
      throw new NotFoundException('DLQ job not found');
    }

    if (dlqJob.requeuedAt) {
      throw new Error('Job already requeued');
    }

    // Re-enqueue to main queue
    const payload = JSON.parse(dlqJob.payload);
    const job = await this.mainQueue.add(
      dlqJob.queueName,
      payload,
      {
        attempts: this.maxRetries,
        backoff: {
          type: 'exponential',
          delay: this.baseDelay,
        },
        removeOnComplete: false,
        removeOnFail: false,
      }
    );

    // Create new job record
    const dbJob = await this.jobRepo.createJob({
      jobId: job.id!,
      queueName: dlqJob.queueName,
      payload: dlqJob.payload,
      requestId: dlqJob.requestId ?? undefined,
      maxAttempts: this.maxRetries,
    });

    // Mark DLQ job as requeued
    await this.jobRepo.markDlqJobRequeued(dto.dlqJobId);

    return this.mapToJobStatusDto(dbJob);
  }

  classifyFailure(error: Error): FailureClassification {
    const message = error.message.toLowerCase();
    
    // Transient errors - should retry
    if (
      message.includes('timeout') ||
      message.includes('econnrefused') ||
      message.includes('network') ||
      message.includes('temporarily unavailable')
    ) {
      return FailureClassification.TRANSIENT;
    }

    // Permanent errors - should not retry
    if (
      message.includes('invalid') ||
      message.includes('not found') ||
      message.includes('unauthorized') ||
      message.includes('forbidden')
    ) {
      return FailureClassification.PERMANENT;
    }

    // Default to transient for safety
    return FailureClassification.TRANSIENT;
  }

  private mapToJobStatusDto(job: any): JobStatusDto {
    return {
      id: job.id,
      jobId: job.jobId,
      queueName: job.queueName,
      status: job.status,
      attempts: job.attempts,
      maxAttempts: job.maxAttempts,
      failureType: job.failureType,
      error: job.error,
      requestId: job.requestId,
      createdAt: job.createdAt,
      movedToDlqAt: job.movedToDlqAt,
    };
  }

  private mapToDlqJobDto(job: any): DlqJobDto {
    return {
      id: job.id,
      originalJobId: job.originalJobId,
      queueName: job.queueName,
      failureType: job.failureType,
      error: job.error,
      attempts: job.attempts,
      requestId: job.requestId,
      createdAt: job.createdAt,
      requeuedAt: job.requeuedAt,
    };
  }
}
