import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDb } from '../db/connection.js';
import { createProjectRepository, type Project } from '../db/repositories/project-repository.js';
import { createRunRepository } from '../db/repositories/run-repository.js';
import { createTaskRepository, type Task } from '../db/repositories/task-repository.js';
import type { RunOptions } from '../runner/agent-driver.js';
import { FakeAgentDriver } from '../runner/fake-agent-driver.js';
import { FakeGitHost } from '../runner/fake-git-host.js';
import { createWorktreeManager } from '../runner/worktree-manager.js';
import { createPRWatcher } from './pr-watcher.js';

const db = createDb(process.env.TEST_DATABASE_URL ?? 'postgres://factory:factory@127.0.0.1:54329/factory_test');
const projects = createProjectRepository(db);
const tasks = createTaskRepository(db);
const runs = createRunRepository(db);
const fixture = (name: string) => fileURLToPath(new URL(`../../fixtures/agent/${name}.json`, import.meta.url));
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' }).trim();

class RecordingDriver extends FakeAgentDriver {
  resumes: { sessionId: string; prompt: string }[] = [];
  override resume(sessionId: string, options: RunOptions) {
    this.resumes.push({ sessionId, prompt: options.prompt });
    return super.resume(sessionId, options);
  }
}

let tmp: string;
let worktrees: ReturnType<typeof createWorktreeManager>;
let host: FakeGitHost;

beforeAll(async () => {
  await migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
});
afterAll(async () => {
  await db.$client.end();
});
beforeEach(async () => {
  await db.execute(sql`TRUNCATE projects, tasks, runs, run_events, approvals RESTART IDENTITY CASCADE`);
  tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'pr-watcher-')));
  worktrees = createWorktreeManager(path.join(tmp, 'worktrees'));
  host = new FakeGitHost();
});
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

/** A task in `review` with its worktree, a finished implementing session and an open PR. */
async function taskInReview(): Promise<{ task: Task; project: Project; pr: FakeGitHost['prs'][number] }> {
  const remote = path.join(tmp, 'remote.git');
  const clonePath = path.join(tmp, 'clone');
  git(tmp, 'init', '--bare', '-b', 'main', remote);
  git(tmp, 'clone', remote, clonePath);
  git(clonePath, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false',
    'commit', '--allow-empty', '-m', 'init');
  const project = await projects.create({ name: 'demo', clonePath, githubRepo: 'o/demo' });
  const task = await tasks.create({ projectId: project.id, title: 'Add greeting', status: 'review' });
  await worktrees.create(project, task);
  const run = await runs.create({ taskId: task.id, stage: 'implementing' });
  await runs.appendEvent({ runId: run.id, sequence: 0, eventType: 'result', payload: { type: 'result', sessionId: 's-impl' } });
  await host.createPR({ owner: 'o', repo: 'demo', head: worktrees.branchName(task), base: 'main', title: 't', body: 'b' });
  const pr = host.prs[0];
  if (!pr) throw new Error('no PR');
  return { task, project, pr };
}

const watcher = (agent = new RecordingDriver(fixture('success'))) =>
  createPRWatcher(db, { gitHost: host, worktrees, agent, turnLimit: 10, timeoutMs: 1000 });
const statusOf = async (task: Task) => (await tasks.findById(task.id))?.status;
const pushes = () => host.calls.filter((c) => c.method === 'push');

describe('PR watcher', () => {
  it('moves a task with a merged PR to done and removes its worktree, keeping the branch', async () => {
    const { task, project, pr } = await taskInReview();
    pr.state = 'merged';
    await watcher().checkPRs();

    expect(await statusOf(task)).toBe('done');
    expect(existsSync(worktrees.worktreePath(project, task))).toBe(false);
    expect(git(project.clonePath, 'branch', '--list', worktrees.branchName(task))).not.toBe('');
  });

  it('moves a task with a closed PR to rejected and removes its worktree', async () => {
    const { task, project, pr } = await taskInReview();
    pr.state = 'closed';
    await watcher().checkPRs();

    expect(await statusOf(task)).toBe('rejected');
    expect(existsSync(worktrees.worktreePath(project, task))).toBe(false);
  });

  it('leaves a task alone while its PR is open with pending or passed checks', async () => {
    const { task, pr } = await taskInReview();
    await watcher().checkPRs();
    pr.checksStatus = 'passed';
    await watcher().checkPRs();

    expect(await statusOf(task)).toBe('review');
    expect(await runs.listByTask(task.id)).toHaveLength(1);
  });

  it('resumes the session once per failed check with its log and pushes the fix', async () => {
    const { task, project, pr } = await taskInReview();
    host.checkLogs.build = 'error TS2322 in app.ts';
    pr.checksStatus = 'failed';
    pr.failedChecks = [{ name: 'build', url: 'https://github.com/o/demo/actions/runs/1/job/2' }];
    const agent = new RecordingDriver(fixture('success'));

    await watcher(agent).checkPRs();
    await watcher(agent).checkPRs(); // same failure again: build already had its attempt

    expect(agent.resumes).toHaveLength(1);
    expect(agent.resumes[0]?.sessionId).toBe('s-impl');
    expect(agent.resumes[0]?.prompt).toContain('`build`');
    expect(agent.resumes[0]?.prompt).toContain('error TS2322 in app.ts');
    expect(pushes()).toEqual([{ method: 'push', args: [worktrees.worktreePath(project, task), worktrees.branchName(task)] }]);
    expect((await runs.listByTask(task.id))[1]).toMatchObject({ stage: 'verifying', status: 'succeeded', checkName: 'build' });

    // A different check that fails later gets its own attempt, resuming the fix run's session.
    pr.failedChecks = [{ name: 'build', url: 'u1' }, { name: 'apk', url: 'u2' }];
    await watcher(agent).checkPRs();
    expect(agent.resumes.map((r) => r.sessionId)).toEqual(['s-impl', '11111111-1111-4111-8111-111111111111']);
    expect(agent.resumes[1]?.prompt).toContain('`apk`');
    expect(pushes()).toHaveLength(2);
    expect(await statusOf(task)).toBe('review');
  });

  it('does not push when the fix run fails, and does not retry that check', async () => {
    const { task, pr } = await taskInReview();
    pr.checksStatus = 'failed';
    pr.failedChecks = [{ name: 'build', url: 'u1' }];
    const agent = new RecordingDriver(fixture('failure'));

    await watcher(agent).checkPRs();
    await watcher(agent).checkPRs();

    expect(agent.resumes).toHaveLength(1);
    expect(pushes()).toEqual([]);
    expect((await runs.listByTask(task.id))[1]).toMatchObject({ status: 'failed', checkName: 'build' });
  });

  it('keeps polling other tasks when one task fails', async () => {
    const { task, pr } = await taskInReview();
    pr.state = 'merged';
    const broken = await projects.create({ name: 'broken', clonePath: tmp, githubRepo: 'not-a-repo' });
    await tasks.create({ projectId: broken.id, title: 'Broken', status: 'review' });
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await watcher().checkPRs();

    expect(error).toHaveBeenCalledWith('PR watcher: task 2:', expect.stringContaining('owner/repo'));
    expect(await statusOf(task)).toBe('done');
    error.mockRestore();
  });
});
