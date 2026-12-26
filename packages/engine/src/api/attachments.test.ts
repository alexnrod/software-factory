import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createAttachmentStore } from '../attachments.js';
import { createDb } from '../db/connection.js';
import { createServer } from './server.js';

const db = createDb(process.env.TEST_DATABASE_URL ?? 'postgres://factory:factory@127.0.0.1:54329/factory_test');
const root = mkdtempSync(path.join(tmpdir(), 'attachments-api-'));
const app = createServer(db, {}, undefined, undefined, createAttachmentStore(root));
const html = '<!doctype html><h1>Design</h1>';

beforeAll(async () => {
  await migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
});
afterAll(async () => {
  await app.close();
  await db.$client.end();
  rmSync(root, { recursive: true, force: true });
});
beforeEach(async () => {
  await db.execute(sql`TRUNCATE projects, epics, tasks, runs, run_events, approvals, worker_heartbeat RESTART IDENTITY CASCADE`);
  rmSync(path.join(root, 'task'), { recursive: true, force: true });
  await app.inject({ method: 'POST', url: '/api/projects', payload: { name: 'p', clonePath: '/tmp/p', githubRepo: 'a/p' } });
  await app.inject({ method: 'POST', url: '/api/tasks', payload: { projectId: 1, title: 'Redesign' } });
  await app.inject({ method: 'POST', url: '/api/epics', payload: { title: 'UI' } });
});

const put = (url: string, payload = html, type = 'text/html') => app.inject({ method: 'PUT', url, payload, headers: { 'content-type': type } });

describe('attachments', () => {
  it('uploads, lists, serves sandboxed and deletes a task file', async () => {
    const up = await put('/api/tasks/1/attachments/Home%20screen.html');
    expect(up.statusCode).toBe(201);
    expect(up.json()).toMatchObject([{ name: 'Home screen.html', size: html.length }]);

    const file = await app.inject({ method: 'GET', url: '/api/tasks/1/attachments/Home%20screen.html' });
    expect(file.body).toBe(html);
    expect(file.headers['content-type']).toContain('text/html');
    expect(file.headers['content-security-policy']).toContain('sandbox');

    expect((await app.inject({ method: 'DELETE', url: '/api/tasks/1/attachments/Home%20screen.html' })).statusCode).toBe(204);
    expect((await app.inject({ method: 'GET', url: '/api/tasks/1/attachments' })).json()).toEqual([]);
    expect((await app.inject({ method: 'GET', url: '/api/tasks/1/attachments/Home%20screen.html' })).statusCode).toBe(404);
  });

  it('works for epics', async () => {
    expect((await put('/api/epics/1/attachments/system.html')).statusCode).toBe(201);
    expect((await app.inject({ method: 'GET', url: '/api/epics/1/attachments' })).json()).toMatchObject([{ name: 'system.html' }]);
  });

  it('refuses unknown owners, bad names and other content types', async () => {
    expect((await put('/api/tasks/9/attachments/a.html')).statusCode).toBe(404);
    expect((await put('/api/tasks/1/attachments/a.js')).statusCode).toBe(400);
    expect((await put('/api/tasks/1/attachments/..%2Fa.html')).statusCode).toBe(400);
    expect((await put('/api/tasks/1/attachments/a.html', '{}', 'application/json')).statusCode).toBe(415);
  });
});
