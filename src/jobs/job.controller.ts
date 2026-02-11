import { Controller, Post, Get, Body, Param, Query, ValidationPipe } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiQuery } from '@nestjs/swagger';
import { JobService } from './job.service';
import { EnqueueJobDto, JobStatusDto, DlqJobDto, RequeueJobDto } from './dto/job.dto';

@ApiTags('jobs')
@Controller('jobs')
export class JobController {
  constructor(private jobService: JobService) {}

  @Post('enqueue')
  @ApiOperation({ summary: 'Enqueue a job with retry policy' })
  @ApiResponse({ status: 201, description: 'Job enqueued', type: JobStatusDto })
  async enqueue(@Body(ValidationPipe) dto: EnqueueJobDto): Promise<JobStatusDto> {
    return this.jobService.enqueueJob(dto);
  }

  @Get(':id/status')
  @ApiOperation({ summary: 'Get job status' })
  @ApiResponse({ status: 200, description: 'Job status', type: JobStatusDto })
  @ApiResponse({ status: 404, description: 'Job not found' })
  async getStatus(@Param('id') id: string): Promise<JobStatusDto> {
    return this.jobService.getJobStatus(id);
  }

  @Get('dlq')
  @ApiOperation({ summary: 'List dead-letter queue jobs' })
  @ApiQuery({ name: 'queueName', required: false })
  @ApiResponse({ status: 200, description: 'DLQ jobs', type: [DlqJobDto] })
  async listDlq(@Query('queueName') queueName?: string): Promise<DlqJobDto[]> {
    return this.jobService.getDlqJobs(queueName);
  }

  @Post('requeue')
  @ApiOperation({ summary: 'Requeue job from DLQ' })
  @ApiResponse({ status: 201, description: 'Job requeued', type: JobStatusDto })
  @ApiResponse({ status: 404, description: 'DLQ job not found' })
  async requeue(@Body(ValidationPipe) dto: RequeueJobDto): Promise<JobStatusDto> {
    return this.jobService.requeueFromDlq(dto);
  }
}
