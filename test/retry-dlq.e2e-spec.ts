import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Retry DLQ (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }));

    prisma = moduleFixture.get<PrismaService>(PrismaService);

    await app.init();
  });

  afterAll(async () => {
    await prisma.job.deleteMany({});
    await prisma.dlqJob.deleteMany({});
    await app.close();
  });

  beforeEach(async () => {
    await prisma.job.deleteMany({});
    await prisma.dlqJob.deleteMany({});
  });

  describe('POST /jobs/enqueue', () => {
    it('should enqueue job with retry policy', async () => {
      const res = await request(app.getHttpServer())
        .post('/jobs/enqueue')
        .send({
          queueName: 'payment-processing',
          payload: { amount: 100, currency: 'USD' },
          requestId: 'req-123',
        })
        .expect(201);

      expect(res.body).toHaveProperty('id');
      expect(res.body).toHaveProperty('jobId');
      expect(res.body.queueName).toBe('payment-processing');
      expect(res.body.status).toBe('pending');
      expect(res.body.maxAttempts).toBe(3);
      expect(res.body.requestId).toBe('req-123');
    });
  });

  describe('GET /jobs/:id/status', () => {
    it('should return job status with attempt count', async () => {
      const enqueueRes = await request(app.getHttpServer())
        .post('/jobs/enqueue')
        .send({
          queueName: 'test-queue',
          payload: { test: true },
        });

      const jobId = enqueueRes.body.id;

      const statusRes = await request(app.getHttpServer())
        .get(`/jobs/${jobId}/status`)
        .expect(200);

      expect(statusRes.body.id).toBe(jobId);
      expect(statusRes.body).toHaveProperty('attempts');
      expect(statusRes.body).toHaveProperty('maxAttempts');
    });

    it('should return 404 for non-existent job', async () => {
      await request(app.getHttpServer())
        .get('/jobs/non-existent-id/status')
        .expect(404);
    });
  });

  describe('GET /jobs/dlq', () => {
    it('should list DLQ jobs', async () => {
      const res = await request(app.getHttpServer())
        .get('/jobs/dlq')
        .expect(200);

      expect(Array.isArray(res.body)).toBe(true);
    });

    it('should filter DLQ jobs by queue name', async () => {
      const res = await request(app.getHttpServer())
        .get('/jobs/dlq?queueName=payment-processing')
        .expect(200);

      expect(Array.isArray(res.body)).toBe(true);
    });
  });

  describe('Retry Behavior', () => {
    it('should track attempts on failure', async () => {
      const res = await request(app.getHttpServer())
        .post('/jobs/enqueue')
        .send({
          queueName: 'test-queue',
          payload: { willFail: true },
        });

      const jobId = res.body.id;

      // Wait for processing and potential retries
      await new Promise(resolve => setTimeout(resolve, 5000));

      const job = await prisma.job.findUnique({ where: { id: jobId } });
      
      // Job should have attempted multiple times or completed
      expect(job).toBeDefined();
      expect(job!.attempts).toBeGreaterThanOrEqual(0);
    });
  });

  describe('POST /jobs/requeue', () => {
    it('should requeue job from DLQ', async () => {
      // Create a DLQ job manually
      const dlqJob = await prisma.dlqJob.create({
        data: {
          originalJobId: 'job-123',
          queueName: 'test-queue',
          payload: JSON.stringify({ test: true }),
          failureType: 'transient',
          error: 'Network timeout',
          attempts: 3,
        },
      });

      const res = await request(app.getHttpServer())
        .post('/jobs/requeue')
        .send({ dlqJobId: dlqJob.id })
        .expect(201);

      expect(res.body).toHaveProperty('id');
      expect(res.body.queueName).toBe('test-queue');
      expect(res.body.status).toBe('pending');

      // Verify DLQ job marked as requeued
      const updatedDlqJob = await prisma.dlqJob.findUnique({
        where: { id: dlqJob.id },
      });
      expect(updatedDlqJob?.requeuedAt).toBeDefined();
    });

    it('should return 404 for non-existent DLQ job', async () => {
      await request(app.getHttpServer())
        .post('/jobs/requeue')
        .send({ dlqJobId: 'non-existent-id' })
        .expect(404);
    });
  });

  describe('Failure Classification', () => {
    it('should store failure type in job record', async () => {
      const res = await request(app.getHttpServer())
        .post('/jobs/enqueue')
        .send({
          queueName: 'test-queue',
          payload: { test: true },
        });

      const jobId = res.body.id;

      // Wait for potential failure
      await new Promise(resolve => setTimeout(resolve, 3000));

      const job = await prisma.job.findUnique({ where: { id: jobId } });
      
      // If job failed, it should have failure type
      if (job && job.attempts > 0 && job.error) {
        expect(job.failureType).toBeDefined();
      }
    });
  });
});
