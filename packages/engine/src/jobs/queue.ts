import { PgBoss } from 'pg-boss';
import type { Db } from '../db/connection.js';
import { createRunRepository, type Run } from '../db/repositories/run-repository.js';

export const RUN_TASK = 'run-task';

export interface RunJob {
  taskId: number;
  stage: Run['stage'];
  runId: number;
}

export type RunHandler = (job: RunJob) => Promise<void>;

export interface JobQueueOptions {
  heartbeatMs?: number;
  /** pg-boss expires a job that runs longer and fails it. Keep it above the agent's wall-clock timeout. */
  expireInSeconds?: number;
}

export async function createJobQueue(
  db: Db,
  connectionString: string,
  { heartbeatMs = 30_000, expireInSeconds = 4 * 3600 }: JobQueueOptions = {},
) {
  const runs = createRunRepository(db);
  const boss = new PgBoss(connectionString);
  boss.on('error', (err: unknown) => {
    console.error('pg-boss:', err);
  });
  await boss.start();
  // No pg-boss retries: a retry would rerun the agent; the factory decides retries per task.
  await boss.createQueue(RUN_TASK, { retryLimit: 0, expireInSeconds });

  return {
    async enqueueRun(taskId: number, stage: RunJob['stage']): Promise<RunJob> {
      const run = await runs.create({ taskId, stage });
      const job: RunJob = { taskId, stage, runId: run.id };
      await boss.send(RUN_TASK, job);
      return job;
    },

    /** One worker, one job at a time. The run's heartbeat_at is updated while the handler runs. */
    async processRuns(handler: RunHandler): Promise<void> {
      await boss.work<RunJob>(RUN_TASK, { localConcurrency: 1, batchSize: 1 }, async ([job]) => {
        if (!job) return;
        const { runId } = job.data;
        await runs.heartbeat(runId);
        const timer = setInterval(() => {
          runs.heartbeat(runId).catch((err: unknown) => {
            console.error(`heartbeat for run ${String(runId)} failed:`, err);
          });
        }, heartbeatMs);
        try {
          await handler(job.data);
        } finally {
          clearInterval(timer);
        }
      });
    },

    /** Waits for the running job to finish before closing; pg-boss would give up after 30 s by default. */
    stop(): Promise<void> {
      return boss.stop({ graceful: true, timeout: expireInSeconds * 1000 });
    },
  };
}

export type JobQueue = Awaited<ReturnType<typeof createJobQueue>>;
