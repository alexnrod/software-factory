# Task ID: 9

**Title:** Implement worktree manager

**Status:** done

**Dependencies:** 1 ✓

**Priority:** high

**Description:** Create the worktree manager that handles creation and cleanup of Git worktrees at <worktree base>/<repo>/<task-id> for task execution. One worktree per task, created on branch factory/<task-id>-<slug> and removed on cleanup.

**Details:**

1. Create packages/engine/src/runner/worktree-manager.ts
2. Accept configurable base directory (no hardcoded default; the caller passes the base path, typically a 'worktrees' directory under the factory's data directory)
3. Implement createWorktree: add worktree from project.clonePath to <baseDir>/<project.name>/<task.id> on branch factory/<task-id>-<slug>
4. Implement removeWorktree: remove worktree and prune
5. Use simple-git or direct git commands via child_process
6. All git operations must be testable against temporary repositories
7. No reset operation: each task gets its own fresh worktree; worktree is removed after the task completes (merged, rejected, or failed)

Worktree path structure: `<baseDir>/<repo>/<task-id>`
- baseDir: configurable, passed to createWorktreeManager()
- repo: project.name
- task-id: task.id

Branch naming: `factory/<task-id>-<slug>` where slug is derived from the task title (lowercase, spaces to hyphens, special chars removed, truncated to reasonable length)

```typescript
// packages/engine/src/runner/worktree-manager.ts
import { exec } from 'child_process';
import { promisify } from 'util';
import path from 'path';
import { rm } from 'fs/promises';

const execAsync = promisify(exec);

export interface Project {
  name: string;
  clonePath: string;
  defaultBranch: string;
}

export interface Task {
  id: number;
  title: string;
}

export interface WorktreeManager {
  create(project: Project, task: Task): Promise<string>; // returns worktree path
  remove(worktreePath: string, projectClonePath: string): Promise<void>;
  getBranchName(task: Task): string;
  getWorktreePath(project: Project, task: Task): string;
}

function slugify(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 50)
    .replace(/-$/, '');
}

export function createWorktreeManager(baseDir: string): WorktreeManager {
  return {
    getBranchName(task: Task): string {
      const slug = slugify(task.title);
      return `factory/${task.id}-${slug}`;
    },

    getWorktreePath(project: Project, task: Task): string {
      return path.join(baseDir, project.name, String(task.id));
    },

    async create(project: Project, task: Task): Promise<string> {
      const branchName = this.getBranchName(task);
      const worktreePath = this.getWorktreePath(project, task);
      
      // git worktree add -b <branch> <path> <base>
      await execAsync(
        `git worktree add -b ${branchName} "${worktreePath}" ${project.defaultBranch}`,
        { cwd: project.clonePath }
      );
      
      return worktreePath;
    },

    async remove(worktreePath: string, projectClonePath: string): Promise<void> {
      // Remove the worktree from git's tracking
      await execAsync(
        `git worktree remove "${worktreePath}" --force`,
        { cwd: projectClonePath }
      );
      // Prune any stale worktree entries
      await execAsync('git worktree prune', { cwd: projectClonePath });
    },
  };
}
```

Usage context from plan.md:
- Runner creates worktree at step 2: `<worktree base>/<repo>/<task-id>` on branch `factory/<task-id>-<slug>`
- Worktree is used for Claude Code sessions during planning, implementation, and review stages
- Worktree is removed after merge (task done), close (task rejected), or failure
- No reset needed: fresh worktree per task lifecycle

**Test Strategy:**

Tests create a temporary bare git repo as 'remote', a clone as 'project', then:

1. createWorktree tests:
   - Verify worktree directory is created at <baseDir>/<projectName>/<taskId>
   - Verify branch factory/<task-id>-<slug> exists in the project repo
   - Verify worktree HEAD matches the base branch commit
   - Verify getBranchName produces correct format
   - Verify getWorktreePath produces correct path structure
   - Verify slugify handles edge cases: special chars, long titles, unicode

2. removeWorktree tests:
   - Verify worktree directory is removed
   - Verify git worktree list no longer shows the removed worktree
   - Verify branch still exists (branch cleanup is separate concern)

3. Edge cases:
   - Task title with special characters slugifies correctly
   - Long task titles are truncated in branch name
   - Multiple worktrees for different tasks don't interfere

No network calls. Run with: pnpm test --filter engine -- worktree-manager
