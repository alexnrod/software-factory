import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';

const git = promisify(execFile).bind(null, 'git');

export interface Project {
  name: string;
  clonePath: string;
  defaultBranch: string;
}

export interface Task {
  id: number;
  title: string;
}

export function slugify(title: string): string {
  return title
    .normalize('NFKD') // splits "é" into "e" + accent so the accent is dropped, not the letter
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/[\s-]+/g, '-')
    .slice(0, 50)
    .replace(/-$/, '');
}

export function createWorktreeManager(baseDir: string) {
  const branchName = (task: Task) => {
    const slug = slugify(task.title);
    return slug ? `factory/${String(task.id)}-${slug}` : `factory/${String(task.id)}`;
  };
  const worktreePath = (project: Project, task: Task) =>
    path.join(baseDir, project.name, String(task.id));

  return {
    branchName,
    worktreePath,

    async create(project: Project, task: Task): Promise<string> {
      const dir = worktreePath(project, task);
      await git(['worktree', 'add', '-b', branchName(task), dir, project.defaultBranch], {
        cwd: project.clonePath,
      });
      return dir;
    },

    // Keeps the branch: deleting it belongs to whoever closes the PR.
    async remove(project: Project, task: Task): Promise<void> {
      await git(['worktree', 'remove', '--force', worktreePath(project, task)], {
        cwd: project.clonePath,
      });
      await git(['worktree', 'prune'], { cwd: project.clonePath });
    },
  };
}
