import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDb } from '../db/connection.js';
import { createApprovalRepository } from '../db/repositories/approval-repository.js';
import { createProjectRepository, type Project } from '../db/repositories/project-repository.js';
import { createRunRepository } from '../db/repositories/run-repository.js';
import { createTaskRepository } from '../db/repositories/task-repository.js';
import { FakeAgentDriver } from '../runner/fake-agent-driver.js';
import { FakeGitHost } from '../runner/fake-git-host.js';
import { createWorker } from './worker.js';

const db = createDb(process.env.TEST_DATABASE_URL ?? 'postgres://factory:factory@127.0.0.1:54329/factory_test');
const projects = createProjectRepository(db);
const tasks = createTaskRepository(db);
const runs = createRunRepository(db);
const approvals = createApprovalRepository(db);
const fixture = (name: string) => fileURLToPath(new URL(`../../fixtures/agent/${name}.json`, import.meta.url));
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd, stdio: 'pipe' });

let tmp: string;
let project: Project;

beforeAll(async () => {
  await migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
});
afterAll(async () => {
  await db.$client.end();
});
beforeEach(async () => {
  await db.execute(sql`TRUNCATE projects, tasks, runs, run_events, approvals, review_rounds, review_decisions RESTART IDENTITY CASCADE`);
  tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'worker-')));
  const clonePath = path.join(tmp, 'clone');
  git(tmp, 'init', '-b', 'main', clonePath);
  mkdirSync(path.join(clonePath, '.claude'));
  writeFileSync(path.join(clonePath, '.claude', 'settings.json'), '{"enabledPlugins": {"ponytail@ponytail": true}}');
  git(clonePath, 'add', '.claude');
  git(clonePath, 'commit', '-m', 'init');
  project = await projects.create({ name: 'demo', clonePath, githubRepo: 'o/demo', checkCommands: ['true'] });
});
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

function worker(fixtures: string[], gitHost = new FakeGitHost()) {
  const config = { worktreeDir: path.join(tmp, 'worktrees'), attachmentsDir: path.join(tmp, 'attachments'), turnLimit: 10, timeoutMs: 5000, verifyMaxAttempts: 3, prPollMs: 1000 };
  const lines: string[] = [];
  const handle = createWorker(db, { agent: new FakeAgentDriver(fixtures.map(fixture)), gitHost, config, log: (l) => lines.push(l) });
  return { handle, lines };
}

/** A task moved into `planning` with its queued run, as POST /start leaves it. */
async function planningJob(title: string) {
  const task = await tasks.create({ projectId: project.id, title, description: 'Add hello.txt.', status: 'planning' });
  const run = await runs.create({ taskId: task.id, stage: 'planning' });
  return { taskId: task.id, stage: 'planning' as const, runId: run.id };
}

async function approve(taskId: number) {
  await approvals.decide(taskId, 'approve', 'go');
  const run = await runs.create({ taskId, stage: 'implementing' });
  return { taskId, stage: 'implementing' as const, runId: run.id };
}

const statusOf = async (id: number) => (await tasks.findById(id))?.status;

describe('worker', () => {
  it('takes a task from planning to awaiting_approval, then from implementing to review', async () => {
    const host = new FakeGitHost();
    const { handle, lines } = worker(['plan', 'success', 'review-clean'], host);
    const job = await planningJob('Add greeting');

    await handle(job);
    expect(await statusOf(job.taskId)).toBe('awaiting_approval');

    await handle(await approve(job.taskId));
    expect(await tasks.findById(job.taskId)).toMatchObject({ status: 'review', prUrl: 'https://github.com/o/demo/pull/1' });
    expect(host.calls.map((c) => c.method)).toEqual(['push', 'createPR']);
    expect((await runs.listByTask(job.taskId)).map((r) => [r.stage, r.status])).toEqual([
      ['planning', 'succeeded'], ['implementing', 'succeeded'], ['reviewing', 'succeeded'],
    ]);
    expect(lines[0]).toBe('T-1 planning run 1 started');
    expect(lines[1]).toMatch(/^T-1 planning run 1 ended: awaiting_approval in \d+s$/);
    expect(lines[3]).toMatch(/^T-1 implementing run 2 ended: review in \d+s$/);
  });

  it('fails the run and the task when a stage throws, and still runs the next job', async () => {
    const host = new FakeGitHost();
    host.push = () => Promise.reject(new Error('push rejected'));
    const { handle, lines } = worker(['plan', 'success', 'plan'], host);
    const first = await planningJob('Add greeting');
    await handle(first);

    const implementing = await approve(first.taskId);
    await handle(implementing);
    expect(await statusOf(first.taskId)).toBe('failed');
    expect(await runs.findById(implementing.runId)).toMatchObject({ status: 'failed', exitReason: 'push rejected', cost: 0.0412 });
    expect(lines[3]).toMatch(/ended: failed: push rejected in/);

    const second = await planningJob('Add farewell');
    await handle(second);
    expect(await statusOf(second.taskId)).toBe('awaiting_approval');
  });
});
