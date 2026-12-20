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
import { createProjectRepository } from '../db/repositories/project-repository.js';
import { createRunRepository } from '../db/repositories/run-repository.js';
import { createTaskRepository, type Task } from '../db/repositories/task-repository.js';
import type { RunOptions } from './agent-driver.js';
import { FakeAgentDriver } from './fake-agent-driver.js';
import { createPlanningStage, parsePlan } from './planning-stage.js';
import { createTaskRunner } from './task-runner.js';
import { createWorktreeManager } from './worktree-manager.js';

const db = createDb(process.env.TEST_DATABASE_URL ?? 'postgres://factory:factory@127.0.0.1:54329/factory_test');
const projects = createProjectRepository(db);
const tasks = createTaskRepository(db);
const runs = createRunRepository(db);
const approvals = createApprovalRepository(db);
const fixture = (name: string) => fileURLToPath(new URL(`../../fixtures/agent/${name}.json`, import.meta.url));
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, stdio: 'pipe' });

class RecordingDriver extends FakeAgentDriver {
  prompts: string[] = [];
  override run(options: RunOptions) {
    this.prompts.push(options.prompt);
    return super.run(options);
  }
}

let tmp: string;

beforeAll(async () => {
  await migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
});
afterAll(async () => {
  await db.$client.end();
});
beforeEach(async () => {
  await db.execute(sql`TRUNCATE projects, tasks, runs, run_events, approvals RESTART IDENTITY CASCADE`);
  tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'planning-stage-')));
});
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

async function plannedTask(): Promise<Task> {
  const clonePath = path.join(tmp, 'clone');
  git(tmp, 'init', '-b', 'main', clonePath);
  mkdirSync(path.join(clonePath, '.claude'));
  writeFileSync(path.join(clonePath, '.claude', 'settings.json'), '{"enabledPlugins": {"ponytail@ponytail": true}}');
  git(clonePath, 'add', '.claude');
  git(clonePath, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', 'commit', '-m', 'init');
  const project = await projects.create({ name: 'demo', clonePath, githubRepo: 'o/demo' });
  return tasks.create({ projectId: project.id, title: 'Add greeting', description: 'Say hello', status: 'planning' });
}

function runStage(agent: FakeAgentDriver, task: Task, stage: 'planning' | 'implementing' = 'planning') {
  const runner = createTaskRunner(db, { agent, worktrees: createWorktreeManager(path.join(tmp, 'wt')), turnLimit: 10, timeoutMs: 1000 });
  return runs.create({ taskId: task.id, stage }).then((run) =>
    stage === 'planning'
      ? createPlanningStage(db, runner).plan({ taskId: task.id, stage, runId: run.id })
      : runner.execute({ taskId: task.id, stage, runId: run.id }));
}

describe('planning stage', () => {
  it('stores the plan and readiness and moves the task to awaiting_approval', async () => {
    const task = await plannedTask();
    const agent = new RecordingDriver(fixture('plan'));
    const run = await runStage(agent, task);

    expect(agent.prompts[0]).toContain('Task: Add greeting');
    expect(agent.prompts[0]).toContain('ponytail');
    expect(run).toMatchObject({ status: 'succeeded', cost: 0.0123 });
    expect(await tasks.findById(task.id)).toMatchObject({
      status: 'awaiting_approval',
      plan: '1. Add hello.txt\n2. Commit it',
      readinessStatus: 'ready',
      readinessReasons: ['Small change.'],
    });
  });

  it('fails the run and task when the output has no plan, keeping the cost', async () => {
    const task = await plannedTask();
    const run = await runStage(new FakeAgentDriver(fixture('success')), task);
    expect(run).toMatchObject({ status: 'failed', cost: 0.0412, exitReason: 'planning output has no JSON object' });
    expect(await tasks.findById(task.id)).toMatchObject({ status: 'failed', plan: null });
  });

  it('starts no implementation run without an approval, and one after it', async () => {
    const task = await plannedTask();
    await runStage(new FakeAgentDriver(fixture('plan')), task);

    const refused = await runStage(new FakeAgentDriver(fixture('success')), task, 'implementing');
    expect(refused).toMatchObject({ status: 'failed', exitReason: 'task is awaiting_approval, run stage is implementing' });

    await approvals.decide(task.id, 'approve');
    expect(await runStage(new FakeAgentDriver(fixture('success')), task, 'implementing')).toMatchObject({ status: 'succeeded' });
  });

  it('rejects malformed plan output', () => {
    expect(() => parsePlan('no json here')).toThrow('no JSON object');
    expect(() => parsePlan('{"plan": "", "status": "ready", "reasons": []}')).toThrow('no plan');
    expect(() => parsePlan('{"plan": "x", "status": "blocked", "reasons": []}')).toThrow('invalid status: blocked');
    expect(() => parsePlan('{"plan": "x", "status": "ready"}')).toThrow('reasons must be a list of strings');
    expect(() => parsePlan('{"plan": "x", "status": "ready", "reasons": [1]}')).toThrow('reasons must be a list of strings');
    expect(parsePlan('I will change `f({})`.\n```json\n{\n  "plan": "x", "status": "ready", "reasons": []}\n```')).toEqual({
      plan: 'x', readinessStatus: 'ready', readinessReasons: [],
    });
    expect(parsePlan('{"plan": "x", "status": "needs_info", "reasons": ["Which API?", "No access"]}')).toEqual({
      plan: 'x', readinessStatus: 'needs_info', readinessReasons: ['Which API?', 'No access'],
    });
  });
});
