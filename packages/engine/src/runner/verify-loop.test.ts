import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDb } from '../db/connection.js';
import { createProjectRepository } from '../db/repositories/project-repository.js';
import { createRunRepository } from '../db/repositories/run-repository.js';
import { createTaskRepository } from '../db/repositories/task-repository.js';
import type { RunOptions } from './agent-driver.js';
import { FakeAgentDriver } from './fake-agent-driver.js';
import { createVerifyLoop, runChecks } from './verify-loop.js';

const db = createDb(process.env.TEST_DATABASE_URL ?? 'postgres://factory:factory@127.0.0.1:54329/factory_test');
const projects = createProjectRepository(db);
const tasks = createTaskRepository(db);
const runs = createRunRepository(db);
const fixture = (name: string) => fileURLToPath(new URL(`../../fixtures/agent/${name}.json`, import.meta.url));

class RecordingDriver extends FakeAgentDriver {
  resumes: { sessionId: string; prompt: string }[] = [];
  override resume(sessionId: string, options: RunOptions) {
    this.resumes.push({ sessionId, prompt: options.prompt });
    return super.resume(sessionId, options);
  }
}

// Fails with "boom" until it has run `failures` times, then passes.
const flaky = (failures: number) =>
  `n=$(cat count 2>/dev/null || echo 0); echo $((n+1)) > count; [ "$n" -ge ${String(failures)} ] || { echo boom $n; exit 1; }`;

let dir: string;

beforeAll(async () => {
  await migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
});
afterAll(async () => {
  await db.$client.end();
});
beforeEach(async () => {
  await db.execute(sql`TRUNCATE projects, tasks, runs, run_events, approvals RESTART IDENTITY CASCADE`);
  dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'verify-loop-')));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function verify(checkCommands: string[], fixtureName = 'success') {
  const project = await projects.create({ name: 'demo', clonePath: dir, githubRepo: 'o/demo', checkCommands });
  const task = await tasks.create({ projectId: project.id, title: 'Add greeting', status: 'verifying' });
  const agent = new RecordingDriver(fixture(fixtureName));
  const ok = await createVerifyLoop(db, { agent, turnLimit: 10, timeoutMs: 1000 }).verify(task, project, dir, 'session-0');
  return { ok, agent, task: await tasks.findById(task.id), runs: await runs.listByTask(task.id) };
}

describe('verify loop', () => {
  it('moves the task to reviewing when the checks pass on the first attempt', async () => {
    const r = await verify(['true', 'echo ok']);
    expect(r.ok).toBe(true);
    expect(r.task).toMatchObject({ status: 'reviewing', attemptCount: 1 });
    expect(r.runs).toEqual([]);
  });

  it('resumes the session with the failing output and passes on the second attempt', async () => {
    const r = await verify(['true', flaky(1)]);
    expect(r.ok).toBe(true);
    expect(r.task).toMatchObject({ status: 'reviewing', attemptCount: 2 });
    expect(r.runs).toMatchObject([{ stage: 'verifying', status: 'succeeded', cost: 0.0412 }]);
    expect(await runs.listEvents(r.runs[0]?.id ?? 0)).toHaveLength(7);
    expect(r.agent.resumes).toHaveLength(1);
    expect(r.agent.resumes[0]?.sessionId).toBe('session-0');
    expect(r.agent.resumes[0]?.prompt).toContain('boom 0');
  });

  it('fails the task after 3 failed attempts, resuming with the newest session id', async () => {
    const r = await verify([flaky(10)]);
    expect(r.ok).toBe(false);
    expect(r.task).toMatchObject({ status: 'failed', attemptCount: 3 });
    expect(r.runs).toMatchObject([{ status: 'succeeded' }, { status: 'succeeded' }]);
    expect(r.agent.resumes.map((x) => x.sessionId)).toEqual(['session-0', '11111111-1111-4111-8111-111111111111']);
  });

  it('fails the task when a resume run fails', async () => {
    const r = await verify(['false'], 'failure');
    expect(r.task).toMatchObject({ status: 'failed', attemptCount: 1 });
    expect(r.runs).toMatchObject([{ stage: 'verifying', status: 'failed' }]);
  });

  it('fails the task when a resume run times out', async () => {
    const r = await verify(['false'], 'timeout');
    expect(r.task?.status).toBe('failed');
    expect(r.runs).toMatchObject([{ status: 'failed', exitReason: 'agent run exceeded 1000 ms' }]);
  });
});

describe('runChecks', () => {
  it('stops at the first failing command and returns its output', async () => {
    const tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'checks-')));
    try {
      expect(await runChecks(['echo out; echo err >&2; exit 2', 'touch never'], tmp, 1000)).toEqual({
        command: 'echo out; echo err >&2; exit 2', output: 'out\nerr\n',
      });
      expect(await runChecks([], tmp, 1000)).toBeNull();
      expect(await runChecks(['echo slow; sleep 5'], tmp, 100)).toMatchObject({ output: 'slow\n' });
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
