import type { Project } from '../db/repositories/project-repository.js';
import type { Task } from '../db/repositories/task-repository.js';
import { splitRepo, type GitHost, type PR } from './git-host.js';
import type { createWorktreeManager } from './worktree-manager.js';

/** Opens the PR for a verified task: pushes its branch and creates the PR against the default branch. */
export function createPRManager(gitHost: GitHost, worktrees: ReturnType<typeof createWorktreeManager>) {
  return {
    async open(task: Task, project: Project): Promise<PR> {
      const [owner, repo] = splitRepo(project.githubRepo);
      const branch = worktrees.branchName(task);
      await gitHost.push(worktrees.worktreePath(project, task), branch);
      return gitHost.createPR({
        owner,
        repo,
        head: branch,
        base: project.defaultBranch,
        title: task.title,
        body: `Implements factory task #${String(task.id)}.\n\n${task.description}`.trim(),
      });
    },
  };
}
