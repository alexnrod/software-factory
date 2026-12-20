import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDb } from '../db/connection.js';
import { createApprovalRepository } from '../db/repositories/approval-repository.js';
import { createTaskRepository } from '../db/repositories/task-repository.js';
import { createProgram } from './program.js';

const db = createDb(process.env.TEST_DATABASE_URL ?? 'postgres://factory:factory@127.0.0.1:54329/factory_test');

beforeAll(async () => {
  await migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
});
afterAll(async () => {
  await db.$client.end();
});
beforeEach(async () => {
  await db.execute(sql`TRUNCATE epics, projects, tasks, runs, run_events, approvals RESTART IDENTITY CASCADE`);
});

async function factory(...args: string[]): Promise<string> {
  const lines: string[] = [];
  await createProgram(db, (text) => lines.push(text)).parseAsync(args, { from: 'user' });
  return lines.join('\n');
}

const addProject = () =>
  factory('project', 'add', '--name', 'pet-diary', '--clone-path', '/tmp/pd', '--repo', 'alexnrod/pet-diary', '--check', 'npm test', 'npm run lint');

describe('factory CLI', () => {
  it('adds a project', async () => {
    expect(await addProject()).toBe('Project 1 pet-diary added');
    const [row] = (await db.execute(sql`SELECT * FROM projects`)).rows;
    expect(row).toMatchObject({ github_repo: 'alexnrod/pet-diary', default_branch: 'main', check_commands: ['npm test', 'npm run lint'], max_review_rounds: 3 });
  });

  it('adds a project with its review round limit', async () => {
    await factory('project', 'add', '--name', 'p', '--clone-path', '/tmp/p', '--repo', 'o/p', '--max-review-rounds', '5');
    const [row] = (await db.execute(sql`SELECT max_review_rounds FROM projects`)).rows;
    expect(row).toEqual({ max_review_rounds: 5 });
  });

  it('adds a task in backlog', async () => {
    await addProject();
    expect(await factory('task', 'add', '--project', '1', '--title', 'Add export', '--priority', 'high')).toBe(
      'Task 1 added to the backlog',
    );
    expect(await createTaskRepository(db).findById(1)).toMatchObject({ projectId: 1, status: 'backlog', priority: 'high', description: '' });
  });

  it('rejects a task for an unknown project', async () => {
    await expect(factory('task', 'add', '--project', '9', '--title', 'X')).rejects.toThrow('Project 9 not found');
  });

  it('adds and lists epics', async () => {
    expect(await factory('epic', 'list')).toBe('No epics');
    expect(await factory('epic', 'add', '--title', 'Export', '--description', 'All exports')).toBe('Epic 1 created');
    await factory('epic', 'add', '--title', 'Sync');
    expect(await factory('epic', 'list')).toBe(['ID  TITLE', '1   Export', '2   Sync'].join('\n'));
    const [row] = (await db.execute(sql`SELECT description FROM epics WHERE id = 1`)).rows;
    expect(row).toEqual({ description: 'All exports' });
  });

  it('adds a task to an epic', async () => {
    await addProject();
    await factory('epic', 'add', '--title', 'Export');
    await factory('task', 'add', '--project', '1', '--title', 'CSV', '--epic', '1');
    expect((await createTaskRepository(db).findById(1))?.epicId).toBe(1);
    await expect(factory('task', 'add', '--project', '1', '--title', 'X', '--epic', '9')).rejects.toThrow('Epic 9 not found');
    expect(await createTaskRepository(db).findById(2)).toBeUndefined();
  });

  it('lists all tasks as a table', async () => {
    expect(await factory('task', 'list')).toBe('No tasks');
    await addProject();
    await factory('task', 'add', '--project', '1', '--title', 'Add export');
    await factory('task', 'add', '--project', '1', '--title', 'Fix crash', '--priority', 'low');
    expect(await factory('task', 'list')).toBe(
      ['ID  PROJECT  STATUS   PRIORITY  TITLE', '1   1        backlog  medium    Add export', '2   1        backlog  low       Fix crash'].join('\n'),
    );
  });

  it('shows one task', async () => {
    await addProject();
    await factory('task', 'add', '--project', '1', '--title', 'Add export', '--description', 'CSV of all entries');
    const out = await factory('task', 'show', '1');
    expect(out).toContain('Title:       Add export');
    expect(out).toContain('Status:      backlog');
    expect(out).toContain('Description: CSV of all entries');
    await expect(factory('task', 'show', '2')).rejects.toThrow('Task 2 not found');
  });

  it('approves a task awaiting approval', async () => {
    await addProject();
    await createTaskRepository(db).create({ projectId: 1, title: 'Add export', status: 'awaiting_approval' });
    expect(await factory('task', 'approve', '1')).toBe('Task 1 approved, moved to implementing');
    expect((await createTaskRepository(db).findById(1))?.status).toBe('implementing');
    expect(await createApprovalRepository(db).listByTask(1)).toMatchObject([{ decision: 'approve', comment: null }]);
  });

  it('rejects a task with a comment', async () => {
    await addProject();
    await createTaskRepository(db).create({ projectId: 1, title: 'Add export', status: 'awaiting_approval' });
    expect(await factory('task', 'reject', '1', '--comment', 'Split it')).toBe('Task 1 rejected, moved to backlog');
    expect((await createTaskRepository(db).findById(1))?.status).toBe('backlog');
    expect(await createApprovalRepository(db).listByTask(1)).toMatchObject([{ decision: 'reject', comment: 'Split it' }]);
  });

  it('refuses to approve a task that is not awaiting approval', async () => {
    await addProject();
    await factory('task', 'add', '--project', '1', '--title', 'Add export');
    await expect(factory('task', 'approve', '1')).rejects.toThrow('Task 1 is backlog, expected awaiting_approval');
    await expect(factory('task', 'approve', '9')).rejects.toThrow('Task 9 not found');
  });
});
