import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createDb } from '../db/connection.js';
import { createProjectRepository } from '../db/repositories/project-repository.js';
import { createRunRepository } from '../db/repositories/run-repository.js';
import { createTaskRepository } from '../db/repositories/task-repository.js';
import { createJobQueue, RUN_TASK, type JobQueue, type RunJob } from './queue.js';

const url = process.env.TEST_DATABASE_URL ?? 'postgres://factory:factory@127.0.0.1:54329/factory_test';
const db = createDb(url);
const runs = createRunRepository(db);
let queue: JobQueue;

beforeAll(async () => {
  await migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
  await db.execute(sql`TRUNCATE projects, tasks, runs, run_events, approvals RESTART IDENTITY CASCADE`);
  queue = await createJobQueue(db, url, { heartbeatMs: 50 });
  await db.execute(sql`DELETE FROM pgboss.job WHERE name = ${RUN_TASK}`);
});
afterAll(async () => {
  await queue.stop();
  await db.$client.end();
});

it('enqueues a run, hands its payload to one worker and heartbeats while it runs', async () => {
  const project = await createProjectRepository(db).create({ name: 'p', clonePath: '/tmp/p', githubRepo: 'o/p' });
  const task = await createTaskRepository(db).create({ projectId: project.id, title: 'T' });

  const job = await queue.enqueueRun(task.id, 'implementing');
  expect(job).toEqual({ taskId: task.id, stage: 'implementing', runId: expect.any(Number) as number });
  expect((await runs.findById(job.runId))?.heartbeatAt).toBeNull();
  const queued = await db.execute(sql`SELECT data FROM pgboss.job WHERE name = ${RUN_TASK}`);
  expect(queued.rows).toEqual([{ data: job }]);

  const second = await queue.enqueueRun(task.id, 'planning');
  const received: RunJob[] = [];
  let active = 0;
  let maxActive = 0;
  const heartbeats = new Set<number>();
  const done = new Promise<void>((resolve) => {
    void queue.processRuns(async (data) => {
      maxActive = Math.max(maxActive, ++active);
      received.push(data);
      for (let i = 0; i < 5; i++) {
        await new Promise((r) => setTimeout(r, 40));
        const at = (await runs.findById(data.runId))?.heartbeatAt;
        if (at && data.runId === job.runId) heartbeats.add(at.getTime());
      }
      active--;
      if (received.length === 2) resolve();
    });
  });
  await done;

  expect(received).toEqual([job, second]);
  expect(maxActive).toBe(1);
  expect(heartbeats.size).toBeGreaterThan(1);
}, 15_000);
