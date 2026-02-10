import { ApiProperty } from '@nestjs/swagger';
import { IsString, IsNotEmpty, IsOptional, IsObject, IsEnum } from 'class-validator';

export enum FailureClassification {
  TRANSIENT = 'transient',
  PERMANENT = 'permanent',
}

export class EnqueueJobDto {
  @ApiProperty({ description: 'Queue name', example: 'payment-processing' })
  @IsString()
  @IsNotEmpty()
  queueName!: string;

  @ApiProperty({ description: 'Job payload' })
  @IsObject()
  @IsNotEmpty()
  payload!: Record<string, any>;

  @ApiProperty({ description: 'Request ID for correlation', required: false })
  @IsString()
  @IsOptional()
  requestId?: string;
}

export class JobStatusDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  jobId!: string;

  @ApiProperty()
  queueName!: string;

  @ApiProperty()
  status!: string;

  @ApiProperty()
  attempts!: number;

  @ApiProperty()
  maxAttempts!: number;

  @ApiProperty({ required: false })
  failureType?: string;

  @ApiProperty({ required: false })
  error?: string;

  @ApiProperty({ required: false })
  requestId?: string;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty({ required: false })
  movedToDlqAt?: Date;
}

export class DlqJobDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  originalJobId!: string;

  @ApiProperty()
  queueName!: string;

  @ApiProperty()
  failureType!: string;

  @ApiProperty()
  error!: string;

  @ApiProperty()
  attempts!: number;

  @ApiProperty({ required: false })
  requestId?: string;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty({ required: false })
  requeuedAt?: Date;
}

export class RequeueJobDto {
  @ApiProperty({ description: 'DLQ job ID to requeue' })
  @IsString()
  @IsNotEmpty()
  dlqJobId!: string;
}
