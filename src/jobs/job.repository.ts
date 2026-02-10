import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Job, DlqJob } from '../../generated/prisma/client';

export interface CreateJobData {
  jobId: string;
  queueName: string;
  payload: string;
  requestId?: string;
  maxAttempts: number;
}

export interface CreateDlqJobData {
  originalJobId: string;
  queueName: string;
  payload: string;
  failureType: string;
  error: string;
  attempts: number;
  requestId?: string;
  metadata?: string;
}

@Injectable()
export class JobRepository {
  constructor(private prisma: PrismaService) {}

  async createJob(data: CreateJobData): Promise<Job> {
    return this.prisma.job.create({ data });
  }

  async findById(id: string): Promise<Job | null> {
    return this.prisma.job.findUnique({ where: { id } });
  }

  async findByJobId(jobId: string): Promise<Job | null> {
    return this.prisma.job.findUnique({ where: { jobId } });
  }

  async updateStatus(id: string, status: string): Promise<Job> {
    return this.prisma.job.update({
      where: { id },
      data: {
        status,
        completedAt: status === 'completed' ? new Date() : undefined,
      },
    });
  }

  async incrementAttempts(id: string, failureType?: string, error?: string): Promise<Job> {
    return this.prisma.job.update({
      where: { id },
      data: {
        attempts: { increment: 1 },
        failureType,
        error,
      },
    });
  }

  async moveToDlq(id: string): Promise<Job> {
    return this.prisma.job.update({
      where: { id },
      data: {
        status: 'moved_to_dlq',
        movedToDlqAt: new Date(),
      },
    });
  }

  async createDlqJob(data: CreateDlqJobData): Promise<DlqJob> {
    return this.prisma.dlqJob.create({ data });
  }

  async findDlqJobs(queueName?: string): Promise<DlqJob[]> {
    return this.prisma.dlqJob.findMany({
      where: queueName ? { queueName } : undefined,
      orderBy: { createdAt: 'desc' },
    });
  }

  async findDlqJobById(id: string): Promise<DlqJob | null> {
    return this.prisma.dlqJob.findUnique({ where: { id } });
  }

  async markDlqJobRequeued(id: string): Promise<DlqJob> {
    return this.prisma.dlqJob.update({
      where: { id },
      data: { requeuedAt: new Date() },
    });
  }
}
