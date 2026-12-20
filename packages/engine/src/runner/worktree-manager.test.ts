import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createWorktreeManager, slugify, type Project } from './worktree-manager.js';

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' }).trim();

let tmp: string;
let project: Project;

beforeEach(() => {
  tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'worktree-manager-')));
  const remote = path.join(tmp, 'remote.git');
  const clonePath = path.join(tmp, 'project');
  git(tmp, 'init', '--bare', '-b', 'main', remote);
  git(tmp, 'clone', remote, clonePath);
  git(clonePath, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false',
    'commit', '--allow-empty', '-m', 'init');
  git(clonePath, 'push', 'origin', 'main');
  project = { name: 'demo', clonePath, defaultBranch: 'main' };
});

afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

describe('slugify', () => {
  it.each([
    ['Add login page', 'add-login-page'],
    ['Fix: crash on "save" (#12)!', 'fix-crash-on-save-12'],
    ['  Café  über  -- naïve ', 'cafe-uber-naive'],
    ['日本語', ''],
    ['a'.repeat(60), 'a'.repeat(50)],
    [`${'a'.repeat(49)} b`, 'a'.repeat(49)],
  ])('%j -> %j', (title, slug) => {
    expect(slugify(title)).toBe(slug);
  });
});

describe('worktree manager', () => {
  it('names branch and path', () => {
    const wm = createWorktreeManager('/base');
    expect(wm.branchName({ id: 7, title: 'Add login page' })).toBe('factory/7-add-login-page');
    expect(wm.branchName({ id: 7, title: '日本語' })).toBe('factory/7');
    expect(wm.worktreePath(project, { id: 7, title: 'x' })).toBe('/base/demo/7');
  });

  it('creates a worktree on a new branch at the base commit and removes it', async () => {
    const wm = createWorktreeManager(path.join(tmp, 'worktrees'));
    const task = { id: 3, title: 'Fix: crash on save!' };

    const dir = await wm.create(project, task);

    expect(dir).toBe(path.join(tmp, 'worktrees', 'demo', '3'));
    expect(git(dir, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('factory/3-fix-crash-on-save');
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(git(project.clonePath, 'rev-parse', 'main'));

    await wm.remove(project, task);

    expect(existsSync(dir)).toBe(false);
    expect(git(project.clonePath, 'worktree', 'list')).not.toContain(dir);
    expect(git(project.clonePath, 'branch', '--list', 'factory/3-fix-crash-on-save')).not.toBe('');
  });

  it('keeps worktrees of different tasks apart', async () => {
    const wm = createWorktreeManager(path.join(tmp, 'worktrees'));
    const a = { id: 1, title: 'one' };
    const b = { id: 2, title: 'two' };
    const dirA = await wm.create(project, a);
    const dirB = await wm.create(project, b);

    await wm.remove(project, a);

    expect(existsSync(dirA)).toBe(false);
    expect(git(dirB, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('factory/2-two');
  });

  it('fails when the task already has a worktree', async () => {
    const wm = createWorktreeManager(path.join(tmp, 'worktrees'));
    const task = { id: 1, title: 'one' };
    await wm.create(project, task);
    await expect(wm.create(project, task)).rejects.toThrow();
  });
});
