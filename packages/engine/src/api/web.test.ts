import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify from 'fastify';
import { afterAll, describe, expect, it } from 'vitest';
import { registerWeb } from './web.js';

const root = mkdtempSync(join(tmpdir(), 'web-'));
mkdirSync(join(root, 'assets'));
writeFileSync(join(root, 'index.html'), '<html>app</html>');
writeFileSync(join(root, 'assets', 'app.js'), 'console.log(1)');

const app = Fastify();
app.get('/api/ping', () => ({ ok: true }));
registerWeb(app, root);
afterAll(() => app.close());

describe('registerWeb', () => {
  it('serves index.html, assets and the API', async () => {
    const index = await app.inject('/');
    expect(index.statusCode).toBe(200);
    expect(index.body).toBe('<html>app</html>');
    const asset = await app.inject('/assets/app.js');
    expect(asset.body).toBe('console.log(1)');
    expect(asset.headers['content-type']).toContain('javascript');
    expect((await app.inject('/api/ping')).json()).toEqual({ ok: true });
  });

  it('falls back to index.html for unknown GET paths outside /api', async () => {
    const res = await app.inject('/tasks/5');
    expect(res.statusCode).toBe(200);
    expect(res.body).toBe('<html>app</html>');
  });

  it('replies 404 JSON for unknown API routes and non-GET requests', async () => {
    const api = await app.inject('/api/nope');
    expect(api.statusCode).toBe(404);
    expect(api.json()).toEqual({ error: 'Route GET /api/nope not found' });
    expect((await app.inject({ method: 'POST', url: '/tasks' })).statusCode).toBe(404);
  });
});
