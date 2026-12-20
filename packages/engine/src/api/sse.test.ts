import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { createDb } from '../db/connection.js';
import { createRunRepository } from '../db/repositories/run-repository.js';
import { createServer } from './server.js';

const db = createDb(process.env.TEST_DATABASE_URL ?? 'postgres://factory:factory@127.0.0.1:54329/factory_test');
const app = createServer(db);
let base = '';

beforeAll(async () => {
  await migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
  base = await app.listen({ host: '127.0.0.1', port: 0 });
});
afterAll(async () => {
  await app.close();
  await db.$client.end();
});
beforeEach(async () => {
  await db.execute(sql`TRUNCATE projects, tasks, runs, run_events, approvals RESTART IDENTITY CASCADE`);
});

/** Opens the stream and returns a reader that yields parsed `data:` payloads. */
async function subscribe(signal: AbortSignal) {
  const res = await fetch(`${base}/api/events`, { signal });
  expect(res.headers.get('content-type')).toBe('text/event-stream');
  if (!res.body) throw new Error('no body');
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  return async function next(): Promise<unknown> {
    for (;;) {
      const end = buffer.indexOf('\n\n');
      if (end >= 0) {
        const frame = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (frame.startsWith('data: ')) return JSON.parse(frame.slice(6));
        continue;
      }
      const { value, done } = await reader.read();
      if (done) throw new Error('stream ended');
      buffer += value;
    }
  };
}

const post = (url: string, body: object) =>
  fetch(`${base}${url}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

it('streams task, run and run event changes', async () => {
  const abort = new AbortController();
  const next = await subscribe(abort.signal);

  await post('/api/projects', { name: 'p', clonePath: '/tmp/p', githubRepo: 'a/p' });
  await post('/api/tasks', { projectId: 1, title: 'Add export' });
  expect(await next()).toEqual({ table: 'tasks', op: 'INSERT', id: 1, status: 'backlog', taskId: null, runId: null });

  const runs = createRunRepository(db);
  await db.execute(sql`UPDATE tasks SET status = 'planning' WHERE id = 1`);
  expect(await next()).toMatchObject({ table: 'tasks', op: 'UPDATE', id: 1, status: 'planning' });
  await runs.create({ taskId: 1, stage: 'planning' });
  expect(await next()).toMatchObject({ table: 'runs', op: 'INSERT', id: 1, taskId: 1, status: 'running' });
  await runs.appendEvent({ runId: 1, sequence: 0, eventType: 'assistant', payload: { type: 'assistant', text: 'hi' } });
  expect(await next()).toMatchObject({ table: 'run_events', op: 'INSERT', id: 1, runId: 1, status: null });

  abort.abort();
});

it('drops disconnected clients and closes open streams on shutdown', async () => {
  const gone = new AbortController();
  await subscribe(gone.signal);
  gone.abort();
  const open = await subscribe(new AbortController().signal);
  await post('/api/projects', { name: 'p', clonePath: '/tmp/p', githubRepo: 'a/p' });
  await post('/api/tasks', { projectId: 1, title: 'X' });
  expect(await open()).toMatchObject({ table: 'tasks', id: 1 });

  const shutdown = createServer(db);
  const url = await shutdown.listen({ host: '127.0.0.1', port: 0 });
  const res = await fetch(`${url}/api/events`);
  await shutdown.close(); // would hang if the open stream kept the server alive
  await expect(res.text()).resolves.toBe(': connected\n\n');
});
