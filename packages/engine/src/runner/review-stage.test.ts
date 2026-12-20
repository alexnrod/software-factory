import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDb } from '../db/connection.js';
import { createProjectRepository } from '../db/repositories/project-repository.js';
import { createReviewRepository } from '../db/repositories/review-repository.js';
import { createRunRepository } from '../db/repositories/run-repository.js';
import { createTaskRepository } from '../db/repositories/task-repository.js';
import { FakeAgentDriver } from './fake-agent-driver.js';
import { FakeGitHost } from './fake-git-host.js';
import { createReviewStage, parseDecisions, parseReview, parseTrailingJson } from './review-stage.js';
import { createWorktreeManager } from './worktree-manager.js';

const db = createDb(process.env.TEST_DATABASE_URL ?? 'postgres://factory:factory@127.0.0.1:54329/factory_test');
const projects = createProjectRepository(db);
const tasks = createTaskRepository(db);
const runs = createRunRepository(db);
const reviews = createReviewRepository(db);
const fixture = (name: string) => fileURLToPath(new URL(`../../fixtures/agent/${name}.json`, import.meta.url));
const worktrees = createWorktreeManager(realpathSync(mkdtempSync(join(tmpdir(), 'review-stage-'))));

beforeAll(async () => {
  await migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
});
afterAll(async () => {
  await db.$client.end();
});
beforeEach(async () => {
  await db.execute(sql`TRUNCATE projects, tasks, runs, run_events, approvals, review_rounds, review_decisions RESTART IDENTITY CASCADE`);
});

/** Runs the review stage on a task in `reviewing` with one fixture per agent run. */
async function review(fixtures: string[], maxReviewRounds = 3, checkCommands: string[] = []) {
  const project = await projects.create({ name: 'demo', clonePath: '/clone', githubRepo: 'o/demo', maxReviewRounds, checkCommands });
  const task = await tasks.create({ projectId: project.id, title: 'Add greeting', description: 'Add hello.txt.', status: 'reviewing' });
  const worktreePath = worktrees.worktreePath(project, task);
  mkdirSync(worktreePath, { recursive: true });
  const host = new FakeGitHost();
  const pr = await host.createPR({ owner: 'o', repo: 'demo', head: worktrees.branchName(task), base: 'main', title: 't', body: 'b' });
  const agent = new FakeAgentDriver(fixtures.map(fixture));
  const ok = await createReviewStage(db, { agent, gitHost: host, worktrees, turnLimit: 10, timeoutMs: 1000 }).review(task, project, pr);
  return {
    ok,
    worktreePath,
    agent,
    pushes: host.calls.filter((c) => c.method === 'push').map((c) => c.args),
    task: await tasks.findById(task.id),
    runs: await runs.listByTask(task.id),
    rounds: await reviews.listRounds(task.id),
    decisions: await reviews.listDecisions(task.id),
  };
}

describe('review stage', () => {
  it('fixes the findings of round 1, passes the rejected ones to round 2, and ends after the clean round', async () => {
    const r = await review(['review-findings', 'review-fix', 'review-clean']);

    expect(r.ok).toBe(true);
    expect(r.task?.status).toBe('review');
    expect(r.task?.prUrl).toBe('https://github.com/o/demo/pull/1');
    expect(r.runs.map((run) => [run.stage, run.status, run.cost])).toEqual([
      ['reviewing', 'succeeded', 0.02], ['reviewing', 'succeeded', 0.03], ['reviewing', 'succeeded', 0.01],
    ]);
    expect(r.rounds).toMatchObject([
      { round: 1, runId: 1, reviewUrl: 'https://github.com/o/demo/pull/1#pullrequestreview-1' },
      { round: 2, runId: 3, reviewUrl: null, findings: [] },
    ]);
    expect(r.rounds[0]?.findings).toHaveLength(3);
    expect(r.decisions.map((d) => [d.round, d.judgment, d.reason])).toEqual([
      [1, 'real_issue', 'Fixed the spelling.'],
      [1, 'false_positive', 'The file ends with a newline.'],
      [1, 'intended', 'The README lists no files.'],
    ]);
    expect(r.pushes).toEqual([[r.worktreePath, 'factory/1-add-greeting']]);

    const [review1, fix1, review2] = r.agent.prompts;
    expect(review1).toContain('# Review, round 1');
    expect(review1).toContain('https://github.com/o/demo/pull/1');
    expect(review1).toContain('Do not raise them again:\n\nNone');
    expect(fix1).toContain('- `hello.txt:1` (Must fix): Greeting is misspelled {sic}.\n- `hello.txt:2` (Should fix)');
    expect(review2).toContain('# Review, round 2');
    expect(review2).toContain(
      '- hello.txt:2 Trailing newline missing (false_positive: The file ends with a newline.)\n' +
        '- README.md:1 Mention hello.txt (intended: The README lists no files.)\n',
    );
    expect(review2).not.toContain('Greeting is misspelled');
  });

  it('ends after a clean first round without a fix run or push', async () => {
    const r = await review(['review-clean']);

    expect(r.task?.status).toBe('review');
    expect(r.runs).toHaveLength(1);
    expect(r.rounds).toMatchObject([{ round: 1, findings: [] }]);
    expect(r.pushes).toEqual([]);
  });

  it('stops after the project round limit with findings left', async () => {
    const r = await review(['review-findings', 'review-fix', 'review-findings', 'review-fix'], 2);

    expect(r.task?.status).toBe('review');
    expect(r.rounds.map((round) => [round.round, round.findings.length])).toEqual([[1, 3], [2, 3]]);
    expect(r.runs).toHaveLength(4);
    expect(r.pushes).toHaveLength(2);
    expect(r.decisions).toHaveLength(6);
  });

  it('fails the run and the task when the reviewer output has no findings JSON', async () => {
    const r = await review(['success']);

    expect(r.ok).toBe(false);
    expect(r.task?.status).toBe('failed');
    expect(r.runs).toMatchObject([{ status: 'failed', cost: 0.0412, exitReason: 'agent output has no trailing JSON' }]);
    expect(r.rounds).toEqual([]);
  });

  it('runs the checks after a fix and fails the task without a push when one fails', async () => {
    const passed = await review(['review-findings', 'review-fix', 'review-clean'], 3, ['true']);
    expect(passed.task?.status).toBe('review');

    await db.execute(sql`TRUNCATE projects, tasks, runs, run_events, review_rounds, review_decisions RESTART IDENTITY CASCADE`);
    const r = await review(['review-findings', 'review-fix'], 3, ['true', 'echo broken; exit 3']);
    expect(r.task?.status).toBe('failed');
    expect(r.runs[1]).toMatchObject({ status: 'failed', exitReason: 'check `echo broken; exit 3` failed after the review fix:\nbroken\n' });
    expect(r.decisions).toEqual([]);
    expect(r.pushes).toEqual([]);
  });

  it('fails the task without a push when the fix run times out', async () => {
    const r = await review(['review-findings', 'timeout']);

    expect(r.task?.status).toBe('failed');
    expect(r.runs.map((run) => run.status)).toEqual(['succeeded', 'failed']);
    expect(r.runs[1]?.exitReason).toMatch(/exceeded/);
    expect(r.pushes).toEqual([]);
  });
});

describe('review output parsing', () => {
  it('reads the trailing JSON after prose with braces and inside a code fence', () => {
    expect(parseTrailingJson('Use {x} here.\n```json\n{"a": [1]}\n```')).toEqual({ a: [1] });
    expect(parseTrailingJson('see [1]\n[{"b": 2}]')).toEqual([{ b: 2 }]);
    expect(() => parseTrailingJson('no json {here')).toThrow('agent output has no trailing JSON');
  });

  it('rejects malformed findings and decisions', () => {
    expect(() => parseReview('{"reviewUrl": null}')).toThrow('no findings array');
    expect(() => parseReview('{"findings": [{"path": "a", "line": "1", "severity": "x", "comment": "c"}]}')).toThrow('invalid finding');
    expect(() => parseDecisions('{"finding": "a"}')).toThrow('not a JSON array');
    expect(() => parseDecisions('[{"finding": "a", "judgment": "maybe", "reason": "r"}]')).toThrow('invalid decision');
  });
});
