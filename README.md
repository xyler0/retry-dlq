# Retry with Dead-Letter Queue

Prevent infinite failure loops with exponential backoff and DLQ.

## Setup

```bash
docker-compose up -d
npm install
npm run prisma:generate
npm run prisma:migrate
npm run start:dev
```

## Why Dead-Letter Queue

### The Problem

Without DLQ, failed jobs either:
- Retry forever (infinite loop, resource waste)
- Fail silently (data loss, no visibility)
- Block the queue (other jobs can't proceed)

### The Solution

Failed jobs after N retries → DLQ for inspection and manual handling.

## Retry Strategy

### Exponential Backoff

```
Attempt 1: Fail → Wait 1s
Attempt 2: Fail → Wait 2s  
Attempt 3: Fail → Wait 4s
Max attempts reached → Move to DLQ
```

**Why exponential?**
- Gives transient issues time to resolve
- Prevents thundering herd
- Reduces load on failing service

### Jitter (Documented)

Adding randomness to backoff prevents synchronized retries:

```typescript
actualDelay = baseDelay * (2 ^ attempt) * (0.5 + random(0, 0.5))
```

**Not implemented** in this repo (BullMQ handles it internally), but important for production.

### Configuration

```env
MAX_RETRY_ATTEMPTS=3      # Total attempts before DLQ
RETRY_BASE_DELAY=1000     # Initial delay in ms
```

## Failure Classification

### Transient Failures (Retry)

❌ Network timeout
❌ Connection refused
❌ Service temporarily unavailable
❌ Rate limit exceeded

**Action**: Retry with backoff

### Permanent Failures (DLQ Immediately)

❌ Invalid payload format
❌ Resource not found  
❌ Unauthorized/Forbidden
❌ Business rule violation

**Action**: Move to DLQ without retry

### Classification Logic

```typescript
classifyFailure(error: Error): FailureClassification {
  const message = error.message.toLowerCase();
  
  if (message.includes('timeout') || message.includes('network')) {
    return 'transient';
  }
  
  if (message.includes('invalid') || message.includes('not found')) {
    return 'permanent';
  }
  
  return 'transient'; // Default to retry for safety
}
```

## Dead-Letter Queue Lifecycle

### 1. Job Creation

```
POST /jobs/enqueue
→ Job added to main queue with retry policy
```

### 2. Processing

```
Worker picks up job
→ Attempt 1: Fails (transient)
→ Wait 1s
→ Attempt 2: Fails (transient)
→ Wait 2s
→ Attempt 3: Fails (transient)
→ Max attempts reached
```

### 3. Move to DLQ

```typescript
{
  originalJobId: "job-123",
  queueName: "payment-processing",
  failureType: "transient",
  error: "Network timeout after 3 attempts",
  attempts: 3,
  requestId: "req-456",
  metadata: {
    lastAttemptAt: "2026-02-11T12:00:00Z",
    stackTrace: "..."
  }
}
```

### 4. Inspection

```
GET /jobs/dlq
→ List all failed jobs
→ Filter by queue, failure type, date
```

### 5. Manual Handling

**Option A: Requeue**
```
POST /jobs/requeue
{ dlqJobId: "dlq-789" }
→ Job moved back to main queue
→ Fresh retry attempts
```

**Option B: Fix and Resubmit**
```
1. Identify root cause
2. Fix issue (code, config, data)
3. Create new job with corrected payload
```

**Option C: Accept Failure**
```
1. Document why job failed
2. Compensate if needed (refund, notification)
3. Archive DLQ record
```

## API Endpoints

### Enqueue Job

```bash
POST /jobs/enqueue
{
  "queueName": "payment-processing",
  "payload": {
    "amount": 100,
    "currency": "USD"
  },
  "requestId": "req-123"
}
```

### Check Status

```bash
GET /jobs/:id/status
```

Response:
```json
{
  "id": "job-abc",
  "jobId": "1",
  "queueName": "payment-processing",
  "status": "pending",
  "attempts": 2,
  "maxAttempts": 3,
  "failureType": "transient",
  "error": "Network timeout",
  "requestId": "req-123"
}
```

### List DLQ Jobs

```bash
GET /jobs/dlq?queueName=payment-processing
```

### Requeue from DLQ

```bash
POST /jobs/requeue
{
  "dlqJobId": "dlq-xyz"
}
```

## Swagger Documentation

API documentation: `http://localhost:3000/api`

## Testing

```bash
npm test
```

Verifies:
- Job fails N times → DLQ
- DLQ job not retried automatically
- Manual requeue works
- Failure reason preserved
- Request ID correlation maintained

## Operational Runbook

### Monitoring

**Key Metrics:**
- DLQ depth (jobs in DLQ)
- DLQ growth rate (jobs/hour)
- Failure types distribution
- Requeue success rate

**Alerts:**
- DLQ depth > 100
- DLQ growth > 10 jobs/minute
- Same error recurring > 10 times

### Investigation

**When DLQ jobs accumulate:**

1. **Check failure types**
   ```sql
   SELECT failure_type, COUNT(*) 
   FROM dlq_jobs 
   GROUP BY failure_type;
   ```

2. **Identify patterns**
   ```sql
   SELECT queue_name, error, COUNT(*) 
   FROM dlq_jobs 
   GROUP BY queue_name, error 
   ORDER BY COUNT(*) DESC;
   ```

3. **Correlate by request**
   ```sql
   SELECT * FROM dlq_jobs 
   WHERE request_id = 'req-123';
   ```

### Resolution

**Transient Failures:**
- Wait for service recovery
- Requeue all affected jobs
- Monitor success rate

**Permanent Failures:**
- Fix root cause (code, validation, data)
- Deploy fix
- Manually recreate jobs with corrected data

**Partial Failures:**
- Split batch into individual jobs
- Process successfully completed items
- Requeue remaining items

### Cleanup

```sql
-- Archive old DLQ jobs
INSERT INTO dlq_archive 
SELECT * FROM dlq_jobs 
WHERE created_at < NOW() - INTERVAL '30 days';

DELETE FROM dlq_jobs 
WHERE created_at < NOW() - INTERVAL '30 days';
```

## Anti-Patterns

❌ **Don't** set infinite retries
```typescript
// Bad
{ attempts: Infinity }

// Good
{ attempts: 3, then DLQ }
```

❌ **Don't** ignore DLQ growth
```typescript
// Bad
if (dlqDepth > 1000) { /* ignore */ }

// Good  
if (dlqDepth > 100) { alert('DLQ growing') }
```

❌ **Don't** auto-requeue from DLQ
```typescript
// Bad
setInterval(() => requeueAllDlqJobs(), 60000)

// Good
Manual inspection → Root cause fix → Selective requeue
```

❌ **Don't** lose failure context
```typescript
// Bad
{ error: 'Failed' }

// Good
{ 
  error: 'Network timeout after 3 attempts',
  failureType: 'transient',
  requestId: 'req-123',
  metadata: { stackTrace, lastAttemptAt }
}
```

❌ **Don't** retry permanent failures
```typescript
// Bad
if (error.includes('invalid')) { retry() }

// Good
if (error.includes('invalid')) { moveToDlq() }
```

## Production Considerations

### Capacity Planning

**DLQ Storage:**
- Estimate: 1% of jobs fail
- Retention: 30 days
- Growth: 1000 jobs/day → 30K DLQ jobs
- Storage: ~30MB (1KB per job)

### Alerting Thresholds

- DLQ depth > 100: Warning
- DLQ depth > 500: Critical
- Single error > 50 instances: Investigate
- DLQ growth rate > 10/min: Incident

### Automation

**Safe to automate:**
- Metrics collection
- Alert generation
- Pattern detection
- Report generation

**Not safe to automate:**
- DLQ requeue (needs human judgment)
- Root cause fixes
- Data correction

## Request Correlation

Track jobs across systems using `requestId`:

```
User Request (req-123)
  → API logs request_id
  → Job created with request_id
  → Job fails with request_id
  → DLQ job has request_id
  → Support can search by request_id
```

Enables:
- End-to-end tracing
- User impact assessment
- Debugging across services

## Failure Metadata

Captured for every DLQ job:

```typescript
{
  originalJobId: "job-123",
  queueName: "payment-processing",
  payload: "{...}",
  failureType: "transient",
  error: "Network timeout",
  attempts: 3,
  requestId: "req-456",
  metadata: {
    lastAttemptAt: "2026-02-11T12:00:00Z",
    stackTrace: "Error: timeout\n  at ...",
    environment: "production",
    workerVersion: "1.2.3"
  }
}
```

## Further Reading

- [Exponential Backoff Best Practices](https://aws.amazon.com/blogs/architecture/exponential-backoff-and-jitter/)
- [Dead Letter Queues](https://www.rabbitmq.com/dlx.html)
- [BullMQ Retry Strategies](https://docs.bullmq.io/guide/retrying-failing-jobs)
