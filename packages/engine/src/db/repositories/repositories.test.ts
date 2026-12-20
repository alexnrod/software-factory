import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { InvalidTransitionError } from '../../domain/task-state-machine.js';
import { createDb } from '../connection.js';
import { createApprovalRepository } from './approval-repository.js';
import { createProjectRepository } from './project-repository.js';
import { createRunRepository } from './run-repository.js';
import { createTaskRepository } from './task-repository.js';

// Test files share factory_test and truncate it, so `npm test` runs files one at a time (--no-file-parallelism).
const db = createDb(process.env.TEST_DATABASE_URL ?? 'postgres://factory:factory@127.0.0.1:54329/factory_test');
const projects = createProjectRepository(db);
const tasks = createTaskRepository(db);
const runs = createRunRepository(db);
const approvals = createApprovalRepository(db);

beforeAll(async () => {
  await migrate(db, { migrationsFolder: fileURLToPath(new URL('../../../drizzle', import.meta.url)) });
});
afterAll(async () => {
  await db.$client.end();
});
beforeEach(async () => {
  await db.execute(sql`TRUNCATE projects, tasks, runs, run_events, approvals RESTART IDENTITY CASCADE`);
});

const newProject = () =>
  projects.create({ name: 'pet-diary', clonePath: '/tmp/pet-diary', githubRepo: 'alexnrod/pet-diary' });

async function taskIn(status: 'backlog' | 'awaiting_approval' | 'review' | 'failed') {
  const project = await newProject();
  return tasks.create({ projectId: project.id, title: 'Add export', status });
}

describe('project repository', () => {
  it('creates, finds and lists projects with defaults', async () => {
    const project = await newProject();
    expect(project).toMatchObject({ id: 1, defaultBranch: 'main', checkCommands: [] });
    expect(await projects.findById(project.id)).toEqual(project);
    expect(await projects.findByName('pet-diary')).toEqual(project);
    expect(await projects.findById(99)).toBeUndefined();
    expect(await projects.list()).toEqual([project]);
  });
});

describe('task repository', () => {
  it('creates tasks in backlog and queries by project and status', async () => {
    const project = await newProject();
    const a = await tasks.create({ projectId: project.id, title: 'A' });
    const b = await tasks.create({ projectId: project.id, title: 'B', status: 'planning' });
    expect(a).toMatchObject({ status: 'backlog', priority: 'medium', attemptCount: 0 });
    expect(await tasks.findById(a.id)).toEqual(a);
    expect(await tasks.listByProject(project.id)).toEqual([a, b]);
    expect(await tasks.findByStatus('planning')).toEqual([b]);
  });

  it('applies a valid transition', async () => {
    const task = await taskIn('backlog');
    const updated = await tasks.updateStatus(task.id, 'planning');
    expect(updated.status).toBe('planning');
    expect(updated.updatedAt.getTime()).toBeGreaterThanOrEqual(task.updatedAt.getTime());
  });

  it('rejects an invalid transition and leaves the task unchanged', async () => {
    const task = await taskIn('backlog');
    await expect(tasks.updateStatus(task.id, 'done')).rejects.toBeInstanceOf(InvalidTransitionError);
    expect((await tasks.findById(task.id))?.status).toBe('backlog');
  });

  it('fails for an unknown task', async () => {
    await expect(tasks.updateStatus(99, 'planning')).rejects.toThrow('Task 99 not found');
  });
});

describe('run repository', () => {
  it('records a run, its events in order and its result', async () => {
    const task = await taskIn('backlog');
    const run = await runs.create({ taskId: task.id, stage: 'implementing' });
    expect(run).toMatchObject({ status: 'running', finishedAt: null });

    await runs.appendEvent({ runId: run.id, sequence: 2, eventType: 'result', payload: { cost: 0.5 } });
    await runs.appendEvent({ runId: run.id, sequence: 1, eventType: 'text', payload: { text: 'hi' } });
    await expect(
      runs.appendEvent({ runId: run.id, sequence: 1, eventType: 'text', payload: {} }),
    ).rejects.toThrow();
    expect((await runs.listEvents(run.id)).map((e) => e.sequence)).toEqual([1, 2]);

    const finished = await runs.finish(run.id, { status: 'succeeded', cost: 0.5, tokens: 1200, exitReason: null });
    expect(finished).toMatchObject({ status: 'succeeded', cost: 0.5, tokens: 1200 });
    expect(finished.finishedAt).toBeInstanceOf(Date);
    expect(await runs.findById(run.id)).toEqual(finished);
    expect(await runs.listByTask(task.id)).toEqual([finished]);
  });

  it('fails to finish an unknown run', async () => {
    await expect(runs.finish(99, { status: 'failed', cost: null, tokens: null, exitReason: 'x' })).rejects.toThrow(
      'Run 99 not found',
    );
  });
});

describe('approval repository', () => {
  it('approve records the approval and moves the task to implementing', async () => {
    const task = await taskIn('awaiting_approval');
    const result = await approvals.decide(task.id, 'approve');
    expect(result.task.status).toBe('implementing');
    expect(result.approval).toMatchObject({ taskId: task.id, decision: 'approve', comment: null });
    expect(await approvals.listByTask(task.id)).toEqual([result.approval]);
  });

  it('reject with a comment moves the task back to backlog', async () => {
    const task = await taskIn('awaiting_approval');
    const result = await approvals.decide(task.id, 'reject', 'split it');
    expect(result.task.status).toBe('backlog');
    expect(result.approval.comment).toBe('split it');
  });

  it.each([
    ['backlog', 'approve'],
    ['review', 'approve'],
    ['failed', 'reject'],
  ] as const)('refuses to decide on a task in %s', async (status, decision) => {
    const task = await taskIn(status);
    await expect(approvals.decide(task.id, decision)).rejects.toThrow(`Task ${String(task.id)} is ${status}, expected awaiting_approval`);
    expect(await approvals.listByTask(task.id)).toEqual([]);
    expect((await tasks.findById(task.id))?.status).toBe(status);
  });
});
