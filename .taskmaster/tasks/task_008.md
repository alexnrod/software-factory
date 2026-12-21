# Task ID: 8

**Title:** Set up pg-boss job queue

**Status:** done

**Dependencies:** 6 ✓

**Priority:** high

**Description:** Install and configure pg-boss for job processing with a single worker, concurrency 1, and heartbeat mechanism for running jobs.

**Details:**

1. Install pg-boss in engine package
2. Create packages/engine/src/jobs/queue.ts with pg-boss initialization
3. Create job types: 'run-task' with taskId, stage, runId payload
4. Configure single worker with concurrency 1
5. Implement heartbeat by updating run.heartbeat_at periodically
6. Add graceful shutdown handling
7. Export queue factory accepting database URL

```typescript
// packages/engine/src/jobs/queue.ts
import PgBoss from 'pg-boss';

export async function createJobQueue(connectionString: string) {
  const boss = new PgBoss(connectionString);
  await boss.start();

  return {
    async enqueueRun(taskId: number, stage: 'planning' | 'implementing'): Promise<string> {
      const runId = await createRun(taskId, stage);
      return boss.send('run-task', { taskId, stage, runId });
    },
    async processRuns(handler: RunHandler): Promise<void> {
      await boss.work('run-task', { teamConcurrency: 1 }, handler);
    },
    async stop(): Promise<void> {
      await boss.stop();
    },
  };
}
```

**Test Strategy:**

Integration tests: enqueue a job, verify it appears in pg-boss tables, process the job with a mock handler, verify handler receives correct payload, test heartbeat updates during processing.
