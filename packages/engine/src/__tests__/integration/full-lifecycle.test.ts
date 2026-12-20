import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDb } from '../../db/connection.js';
import { createApprovalRepository } from '../../db/repositories/approval-repository.js';
import { createProjectRepository, type Project } from '../../db/repositories/project-repository.js';
import { createRunRepository } from '../../db/repositories/run-repository.js';
import { createTaskRepository, type Task } from '../../db/repositories/task-repository.js';
import type { TaskStatus } from '../../db/schema.js';
import { createPRWatcher } from '../../jobs/pr-watcher.js';
import type { RunEvent, RunOptions } from '../../runner/agent-driver.js';
import { FakeAgentDriver } from '../../runner/fake-agent-driver.js';
import { FakeGitHost } from '../../runner/fake-git-host.js';
import { createPlanningStage } from '../../runner/planning-stage.js';
import { createPRManager } from '../../runner/pr-manager.js';
import { createReviewStage } from '../../runner/review-stage.js';
import { createTaskRunner } from '../../runner/task-runner.js';
import { createVerifyLoop } from '../../runner/verify-loop.js';
import { createWorktreeManager } from '../../runner/worktree-manager.js';

const db = createDb(process.env.TEST_DATABASE_URL ?? 'postgres://factory:factory@127.0.0.1:54329/factory_test');
const projects = createProjectRepository(db);
const tasks = createTaskRepository(db);
const runs = createRunRepository(db);
const approvals = createApprovalRepository(db);
const fixture = (name: string) => fileURLToPath(new URL(`../../../fixtures/agent/${name}.json`, import.meta.url));
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], {
    cwd, encoding: 'utf8', stdio: 'pipe',
  }).trim();
const limits = { turnLimit: 10, timeoutMs: 5000 };

/** Replays a fixture like the fake, but also commits a file in the worktree, as a real agent would. */
class CommittingDriver extends FakeAgentDriver {
  constructor(fixturePath: string, private readonly file: string) {
    super(fixturePath);
  }
  override run(options: RunOptions) {
    return this.commitThen(options.worktreePath, super.run(options));
  }
  override resume(sessionId: string, options: RunOptions) {
    return this.commitThen(options.worktreePath, super.resume(sessionId, options));
  }
  private async *commitThen(cwd: string, events: AsyncGenerator<RunEvent>): AsyncGenerator<RunEvent> {
    appendFileSync(path.join(cwd, this.file), 'x\n');
    git(cwd, 'add', this.file);
    git(cwd, 'commit', '-m', `add ${this.file}`);
    yield* events;
  }
}

let tmp: string;
let worktrees: ReturnType<typeof createWorktreeManager>;
let host: FakeGitHost;

beforeAll(async () => {
  await migrate(db, { migrationsFolder: fileURLToPath(new URL('../../../drizzle', import.meta.url)) });
});
afterAll(async () => {
  await db.$client.end();
});
beforeEach(async () => {
  await db.execute(sql`TRUNCATE projects, tasks, runs, run_events, approvals RESTART IDENTITY CASCADE`);
  tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'lifecycle-')));
  worktrees = createWorktreeManager(path.join(tmp, 'worktrees'));
  host = new FakeGitHost();
});
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const statusOf = async (task: Task): Promise<TaskStatus | undefined> => (await tasks.findById(task.id))?.status;

/** A project on a bare remote plus clone, and a backlog task. */
async function newTask(checkCommands: string[]): Promise<{ task: Task; project: Project }> {
  const remote = path.join(tmp, 'remote.git');
  const clonePath = path.join(tmp, 'clone');
  git(tmp, 'init', '--bare', '-b', 'main', remote);
  git(tmp, 'clone', remote, clonePath);
  mkdirSync(path.join(clonePath, '.claude'));
  writeFileSync(path.join(clonePath, '.claude', 'settings.json'), '{"enabledPlugins": {"ponytail@ponytail": true}}');
  git(clonePath, 'add', '.claude');
  git(clonePath, 'commit', '-m', 'init');
  const project = await projects.create({ name: 'demo', clonePath, githubRepo: 'o/demo', checkCommands });
  const task = await tasks.create({ projectId: project.id, title: 'Add greeting', description: 'Add hello.txt.' });
  return { task, project };
}

/** backlog → planning → awaiting_approval, through the planning stage and the plan fixture. */
async function plan(task: Task) {
  await tasks.updateStatus(task.id, 'planning');
  const run = await runs.create({ taskId: task.id, stage: 'planning' });
  const runner = createTaskRunner(db, { agent: new FakeAgentDriver(fixture('plan')), worktrees, ...limits });
  await createPlanningStage(db, runner).plan({ taskId: task.id, stage: 'planning', runId: run.id });
  expect(await tasks.findById(task.id)).toMatchObject({
    status: 'awaiting_approval', plan: '1. Add hello.txt\n2. Commit it', readinessStatus: 'ready', readinessReasons: ['Small change.'],
  });
}

/** Plans, approves and implements the task; returns it in `verifying` with the session to resume. */
async function implement(checkCommands: string[]) {
  const { task, project } = await newTask(checkCommands);
  await plan(task);
  await approvals.decide(task.id, 'approve', 'go');
  expect(await statusOf(task)).toBe('implementing');

  const run = await runs.create({ taskId: task.id, stage: 'implementing' });
  const agent = new CommittingDriver(fixture('success'), 'hello.txt');
  await createTaskRunner(db, { agent, worktrees, ...limits }).execute({ taskId: task.id, stage: 'implementing', runId: run.id });
  expect(await statusOf(task)).toBe('verifying');

  const worktreePath = worktrees.worktreePath(project, task);
  const sessionId = await runs.latestSessionId(task.id);
  if (!sessionId) throw new Error('no session');
  return { task, project, worktreePath, sessionId };
}

const verifyLoop = (file = 'fixed.txt') =>
  createVerifyLoop(db, { agent: new CommittingDriver(fixture('success'), file), ...limits });

/** reviewing → PR opened → review rounds (one with findings, then a clean one) → review. */
async function openPR(task: Task, project: Project) {
  const pr = await createPRManager(host, worktrees).open(task, project); // the fake returns the object it keeps in `prs`
  const agent = new FakeAgentDriver(['review-findings', 'review-fix', 'review-clean'].map(fixture));
  expect(await createReviewStage(db, { agent, gitHost: host, worktrees, ...limits }).review(task, project, pr)).toBe(true);
  return pr;
}

const watcher = () => createPRWatcher(db, { gitHost: host, worktrees, agent: new FakeAgentDriver(fixture('success')), ...limits });

describe('Full task lifecycle', () => {
  it('goes from backlog to done: plan, approve, implement, verify, PR, merge', async () => {
    const { task, project, worktreePath, sessionId } = await implement(['test -f hello.txt']);
    expect(sessionId).toBe('11111111-1111-4111-8111-111111111111');
    expect(git(project.clonePath, 'log', '--format=%s', `main..${worktrees.branchName(task)}`)).toBe('add hello.txt');

    expect(await verifyLoop().verify(task, project, worktreePath, sessionId)).toBe(true);
    expect(await tasks.findById(task.id)).toMatchObject({ status: 'reviewing', attemptCount: 1 });

    const pr = await openPR(task, project);
    expect(host.calls.map((c) => c.method)).toEqual(['push', 'createPR', 'push']);
    expect(await statusOf(task)).toBe('review');
    expect(pr).toMatchObject({ branch: worktrees.branchName(task), state: 'open' });
    expect(host.calls[1]?.args[0]).toMatchObject({ owner: 'o', repo: 'demo', base: 'main', body: 'Implements factory task #1.\n\nAdd hello.txt.' });

    await watcher().checkPRs();
    expect(await statusOf(task)).toBe('review');
    pr.state = 'merged';
    await watcher().checkPRs();
    expect(await statusOf(task)).toBe('done');
    expect(existsSync(worktreePath)).toBe(false);

    expect(await runs.listByTask(task.id)).toMatchObject([
      { stage: 'planning', status: 'succeeded', cost: 0.0123, tokens: 1500 },
      { stage: 'implementing', status: 'succeeded', cost: 0.0412, tokens: 5310 },
      { stage: 'reviewing', status: 'succeeded' },
      { stage: 'reviewing', status: 'succeeded' },
      { stage: 'reviewing', status: 'succeeded' },
    ]);
    expect(await approvals.listByTask(task.id)).toMatchObject([{ decision: 'approve', comment: 'go' }]);
  });

  it('resumes the session when a check fails and passes once the agent fixed it', async () => {
    const { task, project, worktreePath, sessionId } = await implement(['test -f hello.txt', 'test -f fixed.txt']);

    expect(await verifyLoop().verify(task, project, worktreePath, sessionId)).toBe(true);
    expect(await tasks.findById(task.id)).toMatchObject({ status: 'reviewing', attemptCount: 2 });
    expect((await runs.listByTask(task.id)).map((r) => [r.stage, r.status])).toEqual([
      ['planning', 'succeeded'], ['implementing', 'succeeded'], ['verifying', 'succeeded'],
    ]);
    expect(git(worktreePath, 'log', '--format=%s', 'main..')).toBe('add fixed.txt\nadd hello.txt');
  });

  it('fails the task after 3 failed verifications', async () => {
    const { task, project, worktreePath, sessionId } = await implement(['test -f never.txt']);

    expect(await verifyLoop().verify(task, project, worktreePath, sessionId)).toBe(false);
    expect(await tasks.findById(task.id)).toMatchObject({ status: 'failed', attemptCount: 3 });
    expect((await runs.listByTask(task.id)).filter((r) => r.stage === 'verifying')).toHaveLength(2);
  });

  it('sends a rejected plan back to the backlog with the comment, and no implementing run can start', async () => {
    const { task } = await newTask([]);
    await plan(task);
    await approvals.decide(task.id, 'reject', 'split it up');

    expect(await statusOf(task)).toBe('backlog');
    expect(await approvals.listByTask(task.id)).toMatchObject([{ decision: 'reject', comment: 'split it up' }]);
    const run = await runs.create({ taskId: task.id, stage: 'implementing' });
    const runner = createTaskRunner(db, { agent: new FakeAgentDriver(fixture('success')), worktrees, ...limits });
    expect(await runner.execute({ taskId: task.id, stage: 'implementing', runId: run.id })).toMatchObject({ status: 'failed' });
    expect(await statusOf(task)).toBe('backlog');
  });

  it('rejects the task when its PR is closed', async () => {
    const { task, project, worktreePath, sessionId } = await implement(['true']);
    await verifyLoop().verify(task, project, worktreePath, sessionId);
    const pr = await openPR(task, project);

    pr.state = 'closed';
    await watcher().checkPRs();
    expect(await statusOf(task)).toBe('rejected');
    expect(existsSync(worktreePath)).toBe(false);
  });
});
