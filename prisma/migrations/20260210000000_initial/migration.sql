-- CreateTable
CREATE TABLE "jobs" (
    "id" TEXT NOT NULL,
    "job_id" TEXT NOT NULL,
    "queue_name" TEXT NOT NULL,
    "payload" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "failure_type" TEXT,
    "error" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 3,
    "request_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMP(3),
    "moved_to_dlq_at" TIMESTAMP(3),

    CONSTRAINT "jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dlq_jobs" (
    "id" TEXT NOT NULL,
    "original_job_id" TEXT NOT NULL,
    "queue_name" TEXT NOT NULL,
    "payload" TEXT NOT NULL,
    "failure_type" TEXT NOT NULL,
    "error" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL,
    "request_id" TEXT,
    "metadata" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "requeued_at" TIMESTAMP(3),

    CONSTRAINT "dlq_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "jobs_job_id_key" ON "jobs"("job_id");
CREATE INDEX "jobs_queue_name_idx" ON "jobs"("queue_name");
CREATE INDEX "jobs_status_idx" ON "jobs"("status");
CREATE INDEX "jobs_request_id_idx" ON "jobs"("request_id");
CREATE INDEX "dlq_jobs_queue_name_idx" ON "dlq_jobs"("queue_name");
CREATE INDEX "dlq_jobs_failure_type_idx" ON "dlq_jobs"("failure_type");
CREATE INDEX "dlq_jobs_created_at_idx" ON "dlq_jobs"("created_at");
