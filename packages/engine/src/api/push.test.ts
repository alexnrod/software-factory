import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { createDb } from '../db/connection.js';
import { createProjectRepository } from '../db/repositories/project-repository.js';
import { createTaskRepository } from '../db/repositories/task-repository.js';
import { pushSubscriptions } from '../db/schema.js';
import { pushFromEnv, type PushTarget } from './push.js';
import { createServer } from './server.js';

const db = createDb(process.env.TEST_DATABASE_URL ?? 'postgres://factory:factory@127.0.0.1:54329/factory_test');
const sent: { target: PushTarget; payload: unknown }[] = [];
const gone = new Set<string>();
const app = createServer(db, {}, {
  publicKey: 'test-public-key',
  send: (target, payload) => {
    if (gone.has(target.endpoint)) return Promise.reject(Object.assign(new Error('Gone'), { statusCode: 410 }));
    sent.push({ target, payload: JSON.parse(payload) });
    return Promise.resolve();
  },
});
const tasks = createTaskRepository(db);

beforeAll(async () => {
  await migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
  await app.ready();
});
afterAll(async () => {
  await app.close();
  await db.$client.end();
});
beforeEach(async () => {
  await db.execute(sql`TRUNCATE projects, tasks, runs, run_events, approvals, push_subscriptions RESTART IDENTITY CASCADE`);
  sent.length = 0;
  gone.clear();
});

const subscribe = (endpoint: string, auth = 'a') =>
  app.inject({ method: 'POST', url: '/api/push/subscribe', payload: { endpoint, keys: { p256dh: 'p', auth } } });

async function newTask() {
  const project = await createProjectRepository(db).create({ name: 'p', clonePath: '/tmp/p', githubRepo: 'a/p' });
  return tasks.create({ projectId: project.id, title: 'Add export' });
}

it('serves the public key', async () => {
  const res = await app.inject({ method: 'GET', url: '/api/push/key' });
  expect(res.json()).toEqual({ publicKey: 'test-public-key' });
});

it('replies 404 for the key when push is not configured', async () => {
  const off = createServer(db);
  const res = await off.inject({ method: 'GET', url: '/api/push/key' });
  await off.close();
  expect(res.statusCode).toBe(404);
});

it('stores a subscription once per endpoint and rejects invalid input', async () => {
  expect((await subscribe('https://push.example/1')).statusCode).toBe(201);
  expect((await subscribe('https://push.example/1', 'b')).statusCode).toBe(201);
  expect(await db.select({ endpoint: pushSubscriptions.endpoint, auth: pushSubscriptions.auth }).from(pushSubscriptions)).toEqual([
    { endpoint: 'https://push.example/1', auth: 'b' },
  ]);
  const bad = await app.inject({ method: 'POST', url: '/api/push/subscribe', payload: { endpoint: 'x' } });
  expect(bad.statusCode).toBe(400);
});

it('notifies every subscription on plan ready, PR ready and failed', async () => {
  await subscribe('https://push.example/1');
  await subscribe('https://push.example/2');
  const task = await newTask();
  await tasks.updateStatus(task.id, 'planning');
  await tasks.updateStatus(task.id, 'awaiting_approval');
  await vi.waitFor(() => {
    expect(sent).toHaveLength(2);
  });
  expect(sent.map((s) => s.target.endpoint).sort()).toEqual(['https://push.example/1', 'https://push.example/2']);
  expect(sent[0]?.payload).toEqual({ title: 'Plan ready', body: 'Add export', url: `/#/tasks/${String(task.id)}` });

  await db.execute(sql`UPDATE tasks SET status = 'review', pr_url = 'https://github.com/a/p/pull/7' WHERE id = ${task.id}`);
  await db.execute(sql`UPDATE tasks SET status = 'failed' WHERE id = ${task.id}`);
  await vi.waitFor(() => {
    expect(sent).toHaveLength(6);
  });
  expect(sent.slice(2).map((s) => s.payload)).toEqual([
    { title: 'PR ready', body: 'Add export', url: 'https://github.com/a/p/pull/7' },
    { title: 'PR ready', body: 'Add export', url: 'https://github.com/a/p/pull/7' },
    { title: 'Task failed', body: 'Add export', url: `/#/tasks/${String(task.id)}` },
    { title: 'Task failed', body: 'Add export', url: `/#/tasks/${String(task.id)}` },
  ]);
});

it('skips other statuses and updates that keep the status', async () => {
  await subscribe('https://push.example/1');
  const task = await newTask();
  await tasks.updateStatus(task.id, 'planning');
  await tasks.updateStatus(task.id, 'awaiting_approval');
  await db.execute(sql`UPDATE tasks SET plan = 'changed' WHERE id = ${task.id}`);
  await tasks.updateStatus(task.id, 'implementing');
  await tasks.updateStatus(task.id, 'failed');
  await vi.waitFor(() => {
    expect(sent).toHaveLength(2);
  });
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(sent.map((s) => (s.payload as { title: string }).title)).toEqual(['Plan ready', 'Task failed']);
});

it('removes a subscription the push service reports as gone', async () => {
  await subscribe('https://push.example/1');
  await subscribe('https://push.example/gone');
  gone.add('https://push.example/gone');
  const task = await newTask();
  await tasks.updateStatus(task.id, 'planning');
  await tasks.updateStatus(task.id, 'awaiting_approval');
  await vi.waitFor(async () => {
    expect(await db.select({ endpoint: pushSubscriptions.endpoint }).from(pushSubscriptions)).toEqual([
      { endpoint: 'https://push.example/1' },
    ]);
  });
  expect(sent).toHaveLength(1);
});

it('turns push off without both VAPID keys', () => {
  expect(pushFromEnv({})).toBeUndefined();
  expect(pushFromEnv({ VAPID_PUBLIC_KEY: 'k' })).toBeUndefined();
  expect(pushFromEnv({ VAPID_PUBLIC_KEY: 'k', VAPID_PRIVATE_KEY: 'p' })?.publicKey).toBe('k');
});
