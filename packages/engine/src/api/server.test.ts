import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDb } from '../db/connection.js';
import { createRunRepository } from '../db/repositories/run-repository.js';
import { createReviewRepository } from '../db/repositories/review-repository.js';
import { createTaskRepository } from '../db/repositories/task-repository.js';
import { createServer } from './server.js';

const db = createDb(process.env.TEST_DATABASE_URL ?? 'postgres://factory:factory@127.0.0.1:54329/factory_test');
const app = createServer(db);

beforeAll(async () => {
  await migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
});
afterAll(async () => {
  await app.close();
  await db.$client.end();
});
beforeEach(async () => {
  await db.execute(sql`TRUNCATE projects, epics, tasks, runs, run_events, approvals, worker_heartbeat RESTART IDENTITY CASCADE`);
});

async function call(method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object) {
  const res = await app.inject({ method, url, ...(payload && { payload }) });
  return { status: res.statusCode, body: res.json<unknown>() };
}

const project = { name: 'pet-diary', clonePath: '/tmp/pd', githubRepo: 'alexnrod/pet-diary', checkCommands: ['npm test'] };

async function awaitingTask() {
  await call('POST', '/api/projects', project);
  await call('POST', '/api/tasks', { projectId: 1, title: 'Add export' });
  const tasks = createTaskRepository(db);
  await tasks.updateStatus(1, 'planning');
  await tasks.storePlan(1, { plan: 'Do it', readinessStatus: 'needs_info', readinessReasons: ['Which format?'] });
}

describe('health', () => {
  it('returns the last worker heartbeat', async () => {
    expect(await call('GET', '/api/health')).toEqual({ status: 200, body: { api: 'ok', worker: { lastHeartbeatAt: null } } });
    await createRunRepository(db).workerBeat();
    const { body } = await call('GET', '/api/health');
    expect(Date.parse((body as { worker: { lastHeartbeatAt: string } }).worker.lastHeartbeatAt)).toBeGreaterThan(Date.now() - 60_000);
  });
});

describe('projects', () => {
  it('creates, lists and shows projects', async () => {
    expect(await call('POST', '/api/projects', project)).toMatchObject({
      status: 201,
      body: { id: 1, ...project, defaultBranch: 'main', maxReviewRounds: 3 },
    });
    expect(await call('GET', '/api/projects')).toMatchObject({ status: 200, body: [{ id: 1, name: 'pet-diary' }] });
    expect(await call('GET', '/api/projects/1')).toMatchObject({ status: 200, body: { name: 'pet-diary' } });
  });

  it('rejects invalid, duplicate and unknown projects', async () => {
    expect((await call('POST', '/api/projects', { name: 'x' })).status).toBe(400);
    await call('POST', '/api/projects', project);
    expect(await call('POST', '/api/projects', project)).toMatchObject({ status: 409 });
    expect(await call('GET', '/api/projects/9')).toEqual({ status: 404, body: { error: 'Project 9 not found' } });
    expect((await call('GET', '/api/projects/abc')).status).toBe(400);
    expect((await call('GET', '/api/projects/9999999999')).status).toBe(400);
  });
});

describe('tasks', () => {
  it('creates tasks in backlog, lists, filters and shows them', async () => {
    await call('POST', '/api/projects', project);
    expect(await call('POST', '/api/tasks', { projectId: 1, title: 'Add export', priority: 'high', status: 'done' })).toMatchObject({
      status: 201,
      body: { id: 1, status: 'backlog', priority: 'high', description: '' },
    });
    await call('POST', '/api/tasks', { projectId: 1, title: 'Fix crash' });
    await createTaskRepository(db).updateStatus(2, 'planning');
    expect(await call('GET', '/api/tasks')).toMatchObject({ body: [{ title: 'Add export' }, { title: 'Fix crash' }] });
    expect(await call('GET', '/api/tasks?status=planning')).toMatchObject({ body: [{ title: 'Fix crash' }] });
    expect((await call('GET', '/api/tasks?status=nope')).status).toBe(400);
    expect(await call('GET', '/api/tasks/2')).toMatchObject({ status: 200, body: { status: 'planning' } });
  });

  it('rejects invalid tasks and unknown ids', async () => {
    await call('POST', '/api/projects', project);
    expect(await call('POST', '/api/tasks', { projectId: 9, title: 'X' })).toEqual({ status: 400, body: { error: 'Project 9 not found' } });
    expect((await call('POST', '/api/tasks', { projectId: 1, title: '' })).status).toBe(400);
    expect((await call('POST', '/api/tasks', { projectId: 1, title: 'X', priority: 'urgent' })).status).toBe(400);
    expect(await call('GET', '/api/tasks/9')).toEqual({ status: 404, body: { error: 'Task 9 not found' } });
  });
});

describe('epics', () => {
  it('creates, lists, describes and updates epics', async () => {
    expect(await call('POST', '/api/epics', { title: 'Export' })).toMatchObject({ status: 201, body: { id: 1, title: 'Export', description: '' } });
    await call('POST', '/api/projects', project);
    expect(await call('POST', '/api/tasks', { projectId: 1, epicId: 1, title: 'A' })).toMatchObject({ status: 201, body: { epicId: 1 } });
    await call('POST', '/api/tasks', { projectId: 1, title: 'B' });
    expect(await call('GET', '/api/epics')).toMatchObject({ status: 200, body: [{ id: 1, taskCounts: { backlog: 1, done: 0 } }] });
    expect(await call('GET', '/api/epics/1')).toMatchObject({
      status: 200,
      body: { title: 'Export', taskCounts: { backlog: 1 }, tasks: [{ title: 'A' }], cost: 0, tokens: 0, runs: 0 },
    });
    expect(await call('PATCH', '/api/epics/1', { description: '# Goal' })).toMatchObject({ status: 200, body: { title: 'Export', description: '# Goal' } });
  });

  it('moves a task into and out of an epic', async () => {
    await call('POST', '/api/epics', { title: 'Export' });
    await call('POST', '/api/projects', project);
    await call('POST', '/api/tasks', { projectId: 1, title: 'A' });
    expect(await call('PATCH', '/api/tasks/1', { epicId: 1 })).toMatchObject({ status: 200, body: { epicId: 1 } });
    expect(await call('PATCH', '/api/tasks/1', { epicId: null })).toMatchObject({ status: 200, body: { epicId: null } });
    expect(await call('PATCH', '/api/tasks/1', { epicId: 9 })).toEqual({ status: 400, body: { error: 'Epic 9 not found' } });
    expect(await call('PATCH', '/api/tasks/9', { epicId: null })).toEqual({ status: 404, body: { error: 'Task 9 not found' } });
    expect((await call('PATCH', '/api/tasks/1', {})).status).toBe(400);
  });

  it('rejects invalid epics and unknown ids', async () => {
    await call('POST', '/api/projects', project);
    expect((await call('POST', '/api/epics', { title: '' })).status).toBe(400);
    expect((await call('POST', '/api/epics', {})).status).toBe(400);
    expect(await call('POST', '/api/tasks', { projectId: 1, epicId: 9, title: 'A' })).toEqual({ status: 400, body: { error: 'Epic 9 not found' } });
    expect(await call('GET', '/api/epics/9')).toEqual({ status: 404, body: { error: 'Epic 9 not found' } });
    expect(await call('PATCH', '/api/epics/9', { title: 'X' })).toEqual({ status: 404, body: { error: 'Epic 9 not found' } });
    await call('POST', '/api/epics', { title: 'Export' });
    expect((await call('PATCH', '/api/epics/1', {})).status).toBe(400);
    expect((await call('PATCH', '/api/epics/1', { title: '' })).status).toBe(400);
  });
});

describe('approvals', () => {
  it('shows the plan with its readiness status and reasons', async () => {
    await awaitingTask();
    expect(await call('GET', '/api/tasks/1')).toMatchObject({
      status: 200,
      body: { plan: 'Do it', readinessStatus: 'needs_info', readinessReasons: ['Which format?'] },
    });
  });

  it('approves a task awaiting approval', async () => {
    await awaitingTask();
    expect(await call('POST', '/api/tasks/1/approve', {})).toMatchObject({
      status: 201,
      body: { approval: { decision: 'approve', comment: null }, task: { status: 'implementing' } },
    });
    expect(await call('GET', '/api/tasks/1/approvals')).toMatchObject({ body: [{ decision: 'approve' }] });
  });

  it('approves without a body', async () => {
    await awaitingTask();
    expect((await call('POST', '/api/tasks/1/approve')).status).toBe(201);
  });

  it('rejects with a comment and requires one', async () => {
    await awaitingTask();
    expect((await call('POST', '/api/tasks/1/reject', {})).status).toBe(400);
    expect(await call('POST', '/api/tasks/1/reject', { comment: 'Too big' })).toMatchObject({
      status: 201,
      body: { approval: { decision: 'reject', comment: 'Too big' }, task: { status: 'backlog' } },
    });
  });

  it('enqueues implementing on approve and nothing on reject', async () => {
    const enqueued: [number, string][] = [];
    const withQueue = createServer(db, {}, undefined, {
      enqueueRun: (taskId, stage) => {
        enqueued.push([taskId, stage]);
        return Promise.resolve({ taskId, stage, runId: 0 });
      },
    });
    try {
      await awaitingTask();
      await call('POST', '/api/tasks', { projectId: 1, title: 'Add import' });
      const tasks = createTaskRepository(db);
      await tasks.updateStatus(2, 'planning');
      await tasks.storePlan(2, { plan: 'Do it', readinessStatus: 'ready', readinessReasons: [] });
      const reject = await withQueue.inject({ method: 'POST', url: '/api/tasks/2/reject', payload: { comment: 'No' } });
      expect(reject.statusCode).toBe(201);
      expect(enqueued).toEqual([]);
      const approve = await withQueue.inject({ method: 'POST', url: '/api/tasks/1/approve' });
      expect(approve.statusCode).toBe(201);
      expect(enqueued).toEqual([[1, 'implementing']]);
      expect((await withQueue.inject({ method: 'POST', url: '/api/tasks/1/approve' })).statusCode).toBe(409);
      expect(enqueued).toHaveLength(1);
    } finally {
      await withQueue.close();
    }
  });

  it('refuses a task that is not awaiting approval, or unknown', async () => {
    await call('POST', '/api/projects', project);
    await call('POST', '/api/tasks', { projectId: 1, title: 'Add export' });
    expect(await call('POST', '/api/tasks/1/approve', {})).toEqual({
      status: 409,
      body: { error: 'Task 1 is backlog, expected awaiting_approval' },
    });
    expect(await call('GET', '/api/tasks/1/approvals')).toEqual({ status: 200, body: [] });
    expect((await call('POST', '/api/tasks/9/approve', {})).status).toBe(404);
  });
});

describe('retry', () => {
  it('moves a failed task back to backlog and refuses other states', async () => {
    await call('POST', '/api/projects', project);
    await call('POST', '/api/tasks', { projectId: 1, title: 'Add export' });
    expect(await call('POST', '/api/tasks/1/retry')).toEqual({ status: 409, body: { error: 'Task 1 is backlog, expected failed' } });
    const tasks = createTaskRepository(db);
    await tasks.updateStatus(1, 'planning');
    await tasks.updateStatus(1, 'failed');
    expect(await call('POST', '/api/tasks/1/retry')).toMatchObject({ status: 200, body: { status: 'backlog' } });
    expect((await call('POST', '/api/tasks/9/retry')).status).toBe(404);
  });
});

describe('start', () => {
  it('moves a backlog task to planning, enqueues planning and refuses other states', async () => {
    const enqueued: [number, string][] = [];
    const withQueue = createServer(db, {}, undefined, {
      enqueueRun: (taskId, stage) => {
        enqueued.push([taskId, stage]);
        return Promise.resolve({ taskId, stage, runId: 0 });
      },
    });
    try {
      await call('POST', '/api/projects', project);
      await call('POST', '/api/tasks', { projectId: 1, title: 'Add export' });
      const start = (id: number) => withQueue.inject({ method: 'POST', url: `/api/tasks/${String(id)}/start` });
      const res = await start(1);
      expect([res.statusCode, res.json()]).toMatchObject([200, { id: 1, status: 'planning' }]);
      expect(enqueued).toEqual([[1, 'planning']]);
      const again = await start(1);
      expect([again.statusCode, again.json()]).toEqual([409, { error: 'Task 1 is planning, expected backlog' }]);
      expect((await start(9)).statusCode).toBe(404);
      expect(enqueued).toHaveLength(1);
    } finally {
      await withQueue.close();
    }
  });

  it('moves the task without a queue', async () => {
    await call('POST', '/api/projects', project);
    await call('POST', '/api/tasks', { projectId: 1, title: 'Add export' });
    expect(await call('POST', '/api/tasks/1/start')).toMatchObject({ status: 200, body: { status: 'planning' } });
  });
});

describe('runs', () => {
  it('lists runs of a task, shows a run and its events in order', async () => {
    await awaitingTask();
    const runs = createRunRepository(db);
    await runs.create({ taskId: 1, stage: 'planning' });
    await runs.appendEvent({ runId: 1, sequence: 1, eventType: 'result', payload: { type: 'result' } });
    await runs.appendEvent({ runId: 1, sequence: 0, eventType: 'assistant', payload: { type: 'assistant', text: 'hi' } });
    expect(await call('GET', '/api/tasks/1/runs')).toMatchObject({ status: 200, body: [{ id: 1, stage: 'planning', status: 'running' }] });
    expect(await call('GET', '/api/runs/1')).toMatchObject({ status: 200, body: { taskId: 1 } });
    expect(await call('GET', '/api/runs/1/events')).toMatchObject({
      body: [{ sequence: 0, payload: { text: 'hi' } }, { sequence: 1, eventType: 'result' }],
    });
    expect(await call('GET', '/api/runs/9')).toEqual({ status: 404, body: { error: 'Run 9 not found' } });
  });
});

describe('task aggregates', () => {
  it('sums cost, tokens, runs and agent time, counting a running run up to now', async () => {
    await awaitingTask();
    expect(await call('GET', '/api/tasks/1')).toMatchObject({ body: { cost: 0, tokens: 0, runs: 0, agentSeconds: 0 } });
    const runs = createRunRepository(db);
    const ago = (s: number) => new Date(Date.now() - s * 1000);
    await runs.create({ taskId: 1, stage: 'planning', startedAt: ago(100), finishedAt: ago(40), cost: 0.25, tokens: 1000 });
    await runs.create({ taskId: 1, stage: 'implementing', startedAt: ago(30), cost: null, tokens: null });
    const { body } = await call('GET', '/api/tasks/1');
    expect(body).toMatchObject({ cost: 0.25, tokens: 1000, runs: 2 });
    expect((body as { agentSeconds: number }).agentSeconds).toBeGreaterThanOrEqual(90);
    expect((body as { agentSeconds: number }).agentSeconds).toBeLessThan(95);
  });
});

describe('review rounds', () => {
  it('lists rounds with findings per severity, resolutions and decisions', async () => {
    await awaitingTask();
    expect(await call('GET', '/api/tasks/1/review-rounds')).toEqual({ status: 200, body: [] });
    const run = await createRunRepository(db).create({ taskId: 1, stage: 'reviewing' });
    const reviews = createReviewRepository(db);
    const finding = (line: number, severity: string) => ({ path: 'src/a.ts', line, severity, comment: `issue ${String(line)}` });
    await reviews.addRound({ taskId: 1, runId: run.id, round: 1, reviewUrl: 'https://gh/r/1', findings: [finding(1, 'must'), finding(2, 'nice'), finding(10, 'nice')] });
    await reviews.addDecisions([
      { taskId: 1, round: 1, finding: 'src/a.ts:1 fix the crash', judgment: 'real_issue', reason: 'Fixed' },
      { taskId: 1, round: 1, finding: 'src/a.ts:2 move the helper', judgment: 'intended', reason: 'One caller' },
    ]);
    await reviews.addRound({ taskId: 1, runId: run.id, round: 2, reviewUrl: null, findings: [] });
    expect(await call('GET', '/api/tasks/1/review-rounds')).toMatchObject({
      status: 200,
      body: [
        {
          round: 1,
          reviewUrl: 'https://gh/r/1',
          bySeverity: { must: 1, nice: 2 },
          findings: [
            { line: 1, severity: 'must', comment: 'issue 1', resolution: 'fixed' },
            { line: 2, resolution: 'rejected' },
            { line: 10, resolution: 'open' },
          ],
          decisions: [
            { finding: 'src/a.ts:1 fix the crash', judgment: 'real_issue', reason: 'Fixed' },
            { finding: 'src/a.ts:2 move the helper', judgment: 'intended', reason: 'One caller' },
          ],
        },
        { round: 2, reviewUrl: null, bySeverity: {}, findings: [], decisions: [] },
      ],
    });
    expect(await call('GET', '/api/tasks/9/review-rounds')).toEqual({ status: 404, body: { error: 'Task 9 not found' } });
  });
});
