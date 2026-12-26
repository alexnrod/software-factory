import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createServer } from '../api/server.js';
import { createDb } from '../db/connection.js';
import { createRunRepository } from '../db/repositories/run-repository.js';
import { createTaskRepository } from '../db/repositories/task-repository.js';
import { createPRWatcher } from '../jobs/pr-watcher.js';
import { createJobQueue, RUN_TASK, type JobQueue } from '../jobs/queue.js';
import { FakeAgentDriver } from '../runner/fake-agent-driver.js';
import { FakeGitHost } from '../runner/fake-git-host.js';
import { createWorktreeManager } from '../runner/worktree-manager.js';
import { withPRPolling } from './pr-polling.js';
import { createWorker } from './worker.js';

const url = process.env.TEST_DATABASE_URL ?? 'postgres://factory:factory@127.0.0.1:54329/factory_test';
const db = createDb(url);
const tasks = createTaskRepository(db);
const runs = createRunRepository(db);
const fixture = (name: string) => fileURLToPath(new URL(`../../fixtures/agent/${name}.json`, import.meta.url));
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd, stdio: 'pipe' });

let tmp: string;
let queue: JobQueue;
let polling: ReturnType<typeof withPRPolling>;
const gitHost = new FakeGitHost();

beforeAll(async () => {
  await migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
  await db.execute(sql`TRUNCATE projects, tasks, runs, run_events, approvals, review_rounds, review_decisions RESTART IDENTITY CASCADE`);
  tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'e2e-')));
  const clonePath = path.join(tmp, 'clone');
  git(tmp, 'init', '-b', 'main', clonePath);
  mkdirSync(path.join(clonePath, '.claude'));
  writeFileSync(path.join(clonePath, '.claude', 'settings.json'), '{"enabledPlugins": {"ponytail@ponytail": true}}');
  git(clonePath, 'add', '.claude');
  git(clonePath, 'commit', '-m', 'init');

  // The composition of worker/index.ts with the fakes. The poll interval is long so no poll runs during the test.
  const config = { worktreeDir: path.join(tmp, 'worktrees'), attachmentsDir: path.join(tmp, 'attachments'), turnLimit: 10, timeoutMs: 5000, verifyMaxAttempts: 3, prPollMs: 3_600_000 };
  const agent = new FakeAgentDriver(['plan', 'success', 'review-clean'].map(fixture));
  const watcher = createPRWatcher(db, { gitHost, agent, worktrees: createWorktreeManager(config.worktreeDir), turnLimit: 10, timeoutMs: 5000 });
  polling = withPRPolling(createWorker(db, { agent, gitHost, config, log: () => undefined }), () => watcher.checkPRs(), config.prPollMs);
  queue = await createJobQueue(db, url);
  await db.execute(sql`DELETE FROM pgboss.job WHERE name = ${RUN_TASK}`);
  await queue.processRuns(polling.handler);
});
afterAll(async () => {
  await polling.stop();
  await queue.stop();
  await db.$client.end();
  rmSync(tmp, { recursive: true, force: true });
});

async function waitForStatus(id: number, status: string) {
  for (let i = 0; i < 300; i++) {
    if ((await tasks.findById(id))?.status === status) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`task ${String(id)} is ${String((await tasks.findById(id))?.status)}, expected ${status}`);
}

it('drives a task from start through approve to review through the queue and the worker', async () => {
  const app = createServer(db, {}, undefined, queue);
  const post = async (u: string, payload?: object) => {
    const res = await app.inject({ method: 'POST', url: u, ...(payload && { payload }) });
    expect(res.statusCode, res.body).toBeLessThan(300);
    return res.json<{ id: number }>();
  };
  const { id: projectId } = await post('/api/projects', { name: 'demo', clonePath: path.join(tmp, 'clone'), githubRepo: 'o/demo', checkCommands: ['true'] });
  const { id } = await post('/api/tasks', { projectId, title: 'Add greeting', description: 'Add hello.txt.' });

  await post(`/api/tasks/${String(id)}/start`);
  await waitForStatus(id, 'awaiting_approval');
  await post(`/api/tasks/${String(id)}/approve`);
  await waitForStatus(id, 'review');

  expect(await tasks.findById(id)).toMatchObject({ prUrl: 'https://github.com/o/demo/pull/1' });
  expect(gitHost.calls.map((c) => c.method)).toEqual(['push', 'createPR']);
  expect((await runs.listByTask(id)).map((r) => [r.stage, r.status])).toEqual([
    ['planning', 'succeeded'], ['implementing', 'succeeded'], ['reviewing', 'succeeded'],
  ]);
  await app.close();
}, 60_000);
