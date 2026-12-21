import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { InvalidTransitionError } from '../../domain/task-state-machine.js';
import { createDb } from '../connection.js';
import { taskStatus } from '../schema.js';
import { createApprovalRepository } from './approval-repository.js';
import { createEpicRepository } from './epic-repository.js';
import { createProjectRepository } from './project-repository.js';
import { createRunRepository } from './run-repository.js';
import { createTaskRepository } from './task-repository.js';

// Test files share factory_test and truncate it, so `npm test` runs files one at a time (--no-file-parallelism).
const db = createDb(process.env.TEST_DATABASE_URL ?? 'postgres://factory:factory@127.0.0.1:54329/factory_test');
const projects = createProjectRepository(db);
const tasks = createTaskRepository(db);
const runs = createRunRepository(db);
const approvals = createApprovalRepository(db);
const epics = createEpicRepository(db);

beforeAll(async () => {
  await migrate(db, { migrationsFolder: fileURLToPath(new URL('../../../drizzle', import.meta.url)) });
});
afterAll(async () => {
  await db.$client.end();
});
beforeEach(async () => {
  await db.execute(sql`TRUNCATE projects, epics, tasks, runs, run_events, approvals, worker_heartbeat RESTART IDENTITY CASCADE`);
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

describe('readiness', () => {
  it('stores the plan with readiness status and reasons and moves the task to awaiting_approval', async () => {
    const task = await taskIn('backlog');
    await tasks.updateStatus(task.id, 'planning');
    expect(await tasks.storePlan(task.id, { plan: 'Do it', readinessStatus: 'needs_info', readinessReasons: ['Which format?'] }))
      .toMatchObject({ status: 'awaiting_approval', plan: 'Do it', readinessStatus: 'needs_info', readinessReasons: ['Which format?'] });
    expect(task).toMatchObject({ readinessStatus: null, readinessReasons: [] });
  });

  it('migrates a free-text assessment to needs_info with the text as the single reason', async () => {
    const migration = (name: string) =>
      readFileSync(fileURLToPath(new URL(`../../../drizzle/${name}.sql`, import.meta.url)), 'utf8').split('--> statement-breakpoint');
    const client = await db.$client.connect();
    try {
      // Rebuild the state before 0008 inside a transaction, apply 0008 and 0009, then roll everything back.
      await client.query('BEGIN');
      await client.query('ALTER TABLE tasks DROP COLUMN readiness_status, DROP COLUMN readiness_reasons, ADD COLUMN readiness_assessment text');
      await client.query('DROP TYPE readiness_status');
      await client.query(`INSERT INTO projects (name, clone_path, github_repo) VALUES ('p', '/tmp/p', 'a/p')`);
      await client.query(`INSERT INTO tasks (project_id, title, readiness_assessment) VALUES (1, 'old', 'ready: small'), (1, 'new', NULL)`);
      for (const statement of [...migration('0008_readiness_status'), ...migration('0009_drop_readiness_assessment')]) {
        await client.query(statement);
      }
      const { rows } = await client.query('SELECT title, readiness_status, readiness_reasons FROM tasks ORDER BY id');
      expect(rows).toEqual([
        { title: 'old', readiness_status: 'needs_info', readiness_reasons: ['ready: small'] },
        { title: 'new', readiness_status: null, readiness_reasons: [] },
      ]);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });
});

describe('epic repository', () => {
  it('creates, finds, lists and updates epics', async () => {
    const epic = await epics.create({ title: 'Export' });
    expect(epic).toMatchObject({ id: 1, title: 'Export', description: '' });
    expect(await epics.findById(epic.id)).toEqual(epic);
    expect(await epics.findById(99)).toBeUndefined();
    const updated = await epics.update(epic.id, { description: '# Goal' });
    expect(updated).toEqual({ ...epic, description: '# Goal' });
    expect(await epics.list()).toEqual([updated]);
    await expect(epics.update(99, { title: 'X' })).rejects.toThrow('Epic 99 not found');
  });

  it('describes an epic with its tasks across projects', async () => {
    const epic = await epics.create({ title: 'Export' });
    const p1 = await newProject();
    const p2 = await projects.create({ name: 'other', clonePath: '/tmp/other', githubRepo: 'alexnrod/other' });
    const a = await tasks.create({ projectId: p1.id, epicId: epic.id, title: 'A' });
    const b = await tasks.create({ projectId: p2.id, epicId: epic.id, title: 'B' });
    await tasks.create({ projectId: p1.id, title: 'No epic' });
    expect(await tasks.listByEpic(epic.id)).toEqual([a, b]);
    await tasks.updateStatus(b.id, 'planning');
    const b2 = await tasks.findById(b.id);
    const r1 = await runs.create({ taskId: a.id, stage: 'planning' });
    await runs.finish(r1.id, { status: 'succeeded', cost: 0.25, tokens: 1000, exitReason: null });
    const r2 = await runs.create({ taskId: b.id, stage: 'planning' });
    await runs.finish(r2.id, { status: 'failed', cost: 0.5, tokens: 3000, exitReason: 'x' });
    await runs.create({ taskId: b.id, stage: 'planning' }); // still running, no cost yet
    const counts = Object.fromEntries(taskStatus.enumValues.map((s) => [s, 0]));
    const taskCounts = { ...counts, backlog: 1, planning: 1 };
    expect(await epics.describe(epic.id)).toEqual({ ...epic, taskCounts, tasks: [a, b2], cost: 0.75, tokens: 4000, runs: 3 });
    const empty = await epics.create({ title: 'Empty' });
    expect(await epics.listWithCounts()).toEqual([
      { ...epic, taskCounts },
      { ...empty, taskCounts: counts },
    ]);
    expect(await epics.describe(empty.id)).toEqual({ ...empty, taskCounts: counts, tasks: [], cost: 0, tokens: 0, runs: 0 });
    expect(await epics.describe(99)).toBeUndefined();
  });

  it('refuses a task with an unknown epic and deleting an epic that has tasks', async () => {
    const epic = await epics.create({ title: 'Export' });
    const project = await newProject();
    await expect(tasks.create({ projectId: project.id, epicId: 99, title: 'A' })).rejects.toThrow();
    await tasks.create({ projectId: project.id, epicId: epic.id, title: 'A' });
    await expect(db.execute(sql`DELETE FROM epics WHERE id = ${epic.id}`)).rejects.toThrow();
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

  it('fails stale running runs and their tasks on startup', async () => {
    const stale = await tasks.create({ projectId: (await newProject()).id, title: 'Stale', status: 'implementing' });
    const fresh = await tasks.create({ projectId: stale.projectId, title: 'Fresh', status: 'implementing' });
    const queued = await tasks.create({ projectId: stale.projectId, title: 'Queued', status: 'planning' });
    const staleRun = await runs.create({ taskId: stale.id, stage: 'implementing', heartbeatAt: new Date(Date.now() - 6 * 60_000) });
    const freshRun = await runs.create({ taskId: fresh.id, stage: 'implementing', heartbeatAt: new Date(Date.now() - 60_000) });
    await runs.create({ taskId: queued.id, stage: 'planning' });

    expect((await runs.failStale()).map((r) => r.id)).toEqual([staleRun.id]);
    expect(await runs.findById(staleRun.id)).toMatchObject({ status: 'failed', exitReason: 'worker restarted' });
    expect(await runs.findById(freshRun.id)).toMatchObject({ status: 'running', finishedAt: null });
    expect((await tasks.list()).map((t) => t.status)).toEqual(['failed', 'implementing', 'planning']);
  });

  it('keeps one worker heartbeat row', async () => {
    expect(await runs.lastWorkerHeartbeat()).toBeNull();
    await runs.workerBeat();
    const first = await runs.lastWorkerHeartbeat();
    await runs.workerBeat();
    expect((await runs.lastWorkerHeartbeat())?.getTime()).toBeGreaterThanOrEqual(first?.getTime() ?? Infinity);
    expect((await db.execute(sql`SELECT count(*)::int AS n FROM worker_heartbeat`)).rows).toEqual([{ n: 1 }]);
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
