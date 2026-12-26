import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createAttachmentStore } from '../attachments.js';
import { createDb } from '../db/connection.js';
import { createProjectRepository } from '../db/repositories/project-repository.js';
import { createRunRepository } from '../db/repositories/run-repository.js';
import { createTaskRepository, type Task } from '../db/repositories/task-repository.js';
import type { TaskStatus } from '../db/schema.js';
import { FakeAgentDriver } from './fake-agent-driver.js';
import { createTaskRunner } from './task-runner.js';
import { createWorktreeManager } from './worktree-manager.js';

const db = createDb(process.env.TEST_DATABASE_URL ?? 'postgres://factory:factory@127.0.0.1:54329/factory_test');
const projects = createProjectRepository(db);
const tasks = createTaskRepository(db);
const runs = createRunRepository(db);
const fixture = (name: string) => fileURLToPath(new URL(`../../fixtures/agent/${name}.json`, import.meta.url));
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' }).trim();

let tmp: string;
let worktrees: ReturnType<typeof createWorktreeManager>;

beforeAll(async () => {
  await migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
});
afterAll(async () => {
  await db.$client.end();
});
beforeEach(async () => {
  await db.execute(sql`TRUNCATE projects, tasks, runs, run_events, approvals RESTART IDENTITY CASCADE`);
  tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'task-runner-')));
  worktrees = createWorktreeManager(path.join(tmp, 'worktrees'));
});
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

async function taskIn(status: TaskStatus): Promise<Task> {
  const remote = path.join(tmp, 'remote.git');
  const clonePath = path.join(tmp, 'clone');
  git(tmp, 'init', '--bare', '-b', 'main', remote);
  git(tmp, 'clone', remote, clonePath);
  mkdirSync(path.join(clonePath, '.claude'));
  writeFileSync(path.join(clonePath, '.claude', 'settings.json'), '{"enabledPlugins": {"ponytail@ponytail": true}}');
  git(clonePath, 'add', '.claude');
  git(clonePath, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', 'commit', '-m', 'init');
  const project = await projects.create({ name: 'demo', clonePath, githubRepo: 'o/demo' });
  return tasks.create({ projectId: project.id, title: 'Add greeting', status });
}

async function execute(task: Task, stage: 'planning' | 'implementing', fixtureName: string) {
  const runner = createTaskRunner(db, {
    agent: new FakeAgentDriver(fixture(fixtureName)),
    worktrees,
    turnLimit: 10,
    timeoutMs: 1000,
  });
  const run = await runs.create({ taskId: task.id, stage });
  return runner.execute({ taskId: task.id, stage, runId: run.id });
}

const statusOf = async (task: Task) => (await tasks.findById(task.id))?.status;

describe('task runner', () => {
  it('runs the agent in a new worktree, stores every event and the result', async () => {
    const task = await taskIn('implementing');
    const run = await execute(task, 'implementing', 'success');

    const dir = path.join(tmp, 'worktrees', 'demo', String(task.id));
    expect(existsSync(dir)).toBe(true);
    expect(git(dir, 'branch', '--show-current')).toBe(`factory/${String(task.id)}-add-greeting`);
    expect(run).toMatchObject({ status: 'succeeded', cost: 0.0412, tokens: 5310, exitReason: null });
    expect(run.finishedAt).toBeInstanceOf(Date);
    const events = await runs.listEvents(run.id);
    expect(events.map((e) => [e.sequence, e.eventType])).toEqual([
      [0, 'assistant'], [1, 'tool_use'], [2, 'tool_result'], [3, 'tool_use'], [4, 'tool_result'],
      [5, 'assistant'], [6, 'result'],
    ]);
    expect(events[6]?.payload).toMatchObject({ sessionId: '11111111-1111-4111-8111-111111111111' });
    expect(await statusOf(task)).toBe('verifying');
  });

  it('marks the run and task failed on an error event, keeping cost and tokens', async () => {
    const task = await taskIn('implementing');
    const run = await execute(task, 'implementing', 'failure');
    expect(run).toMatchObject({
      status: 'failed', cost: 0.0187, tokens: 2204, exitReason: 'Reached maximum number of turns (2)',
    });
    expect(await runs.listEvents(run.id)).toHaveLength(5);
    expect(await statusOf(task)).toBe('failed');
  });

  it('marks the run and task failed on a timeout, keeping the partial stream', async () => {
    const task = await taskIn('planning');
    const run = await execute(task, 'planning', 'timeout');
    expect(run).toMatchObject({ status: 'failed', cost: null, exitReason: 'agent run exceeded 1000 ms' });
    expect(await runs.listEvents(run.id)).toHaveLength(2);
    expect(await statusOf(task)).toBe('failed');
  });

  it('keeps a planned task in planning and reuses its worktree for implementing', async () => {
    const task = await taskIn('planning');
    expect(await execute(task, 'planning', 'success')).toMatchObject({ status: 'succeeded' });
    expect(await statusOf(task)).toBe('planning');

    await tasks.updateStatus(task.id, 'awaiting_approval');
    await tasks.updateStatus(task.id, 'implementing');
    expect(await execute(task, 'implementing', 'success')).toMatchObject({ status: 'succeeded' });
    expect(await statusOf(task)).toBe('verifying');
  });

  it('refuses a run whose stage does not match the task state', async () => {
    const task = await taskIn('awaiting_approval');
    const run = await execute(task, 'implementing', 'success');
    expect(run).toMatchObject({ status: 'failed', exitReason: 'task is awaiting_approval, run stage is implementing' });
    expect(await runs.listEvents(run.id)).toEqual([]);
    expect(existsSync(path.join(tmp, 'worktrees'))).toBe(false);
    expect(await statusOf(task)).toBe('awaiting_approval');
  });

  it('fails the run before the agent starts when the project does not enable ponytail', async () => {
    const task = await taskIn('implementing');
    const clonePath = path.join(tmp, 'clone');
    git(clonePath, 'rm', '-q', '.claude/settings.json');
    git(clonePath, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', 'commit', '-m', 'drop ponytail');

    const run = await execute(task, 'implementing', 'success');
    expect(run.status).toBe('failed');
    expect(run.exitReason).toContain('ponytail readiness check failed');
    expect(await runs.listEvents(run.id)).toEqual([]);
    expect(await statusOf(task)).toBe('failed');
  });

  it('lists the task and epic attachments in the prompt and lets the agent read their folders', async () => {
    const task = await taskIn('implementing');
    const attachments = createAttachmentStore(path.join(tmp, 'attachments'));
    await attachments.save('task', task.id, 'screen.html', Buffer.from('<p>x</p>'));
    const agent = new FakeAgentDriver(fixture('success'));
    const runner = createTaskRunner(db, { agent, worktrees, turnLimit: 10, timeoutMs: 1000, attachments });
    const run = await runs.create({ taskId: task.id, stage: 'implementing' });
    await runner.execute({ taskId: task.id, stage: 'implementing', runId: run.id });
    const file = path.join(tmp, 'attachments', 'task', String(task.id), 'screen.html');
    expect(agent.prompts[0]).toContain(`- ${file}`);
    expect(agent.readDirs[0]).toEqual([path.dirname(file)]);
  });
});
