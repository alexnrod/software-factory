import { describe, expect, it } from 'vitest';
import type { Project } from '../db/repositories/project-repository.js';
import type { Task } from '../db/repositories/task-repository.js';
import { FakeGitHost } from './fake-git-host.js';
import { createPRManager } from './pr-manager.js';
import { createWorktreeManager } from './worktree-manager.js';

describe('PR manager', () => {
  it('pushes the task branch, then opens a PR against the default branch with the task in the body', async () => {
    const host = new FakeGitHost();
    const project = { name: 'demo', githubRepo: 'o/demo', defaultBranch: 'main' } as Project;
    const task = { id: 4, title: 'Add greeting', description: 'Say hello.' } as Task;

    const pr = await createPRManager(host, createWorktreeManager('/wt')).open(task, project);

    expect(pr).toMatchObject({ number: 1, branch: 'factory/4-add-greeting', state: 'open' });
    expect(host.calls).toEqual([
      { method: 'push', args: ['/wt/demo/4', 'factory/4-add-greeting'] },
      {
        method: 'createPR',
        args: [{
          owner: 'o', repo: 'demo', head: 'factory/4-add-greeting', base: 'main',
          title: 'Add greeting', body: 'Implements factory task #4.\n\nSay hello.',
        }],
      },
    ]);
  });
});
