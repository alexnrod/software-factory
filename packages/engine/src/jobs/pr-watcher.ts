import { existsSync } from 'node:fs';
import type { Db } from '../db/connection.js';
import { createProjectRepository, type Project } from '../db/repositories/project-repository.js';
import { createRunRepository } from '../db/repositories/run-repository.js';
import { createTaskRepository, type Task } from '../db/repositories/task-repository.js';
import { renderPrompt } from '../prompts.js';
import type { AgentDriver } from '../runner/agent-driver.js';
import { splitRepo, type GitHost, type PR } from '../runner/git-host.js';
import { errorMessage, failed, recordEvents } from '../runner/task-runner.js';
import { MAX_OUTPUT_CHARS } from '../runner/verify-loop.js';
import type { createWorktreeManager } from '../runner/worktree-manager.js';

export interface PRWatcherOptions {
  gitHost: GitHost;
  worktrees: ReturnType<typeof createWorktreeManager>;
  agent: AgentDriver;
  turnLimit: number;
  timeoutMs: number;
}

/**
 * Polls the PR of every task in `review`. Merged moves the task to `done`, closed to `rejected`; both
 * remove the worktree. A failed check gets one fix run per check name: the agent session is resumed
 * with the check's log and a successful fix is pushed. Checks that failed again are left to the human.
 */
export function createPRWatcher(db: Db, { gitHost, worktrees, agent, turnLimit, timeoutMs }: PRWatcherOptions) {
  const projects = createProjectRepository(db);
  const tasks = createTaskRepository(db);
  const runs = createRunRepository(db);

  async function fixCheck(task: Task, project: Project, pr: PR): Promise<void> {
    const tried = new Set((await runs.listByTask(task.id)).map((r) => r.checkName));
    const check = pr.failedChecks.find((c) => !tried.has(c.name));
    if (!check) return;

    const [owner, repo] = splitRepo(project.githubRepo);
    const log = (await gitHost.getCheckLog(owner, repo, check)).slice(-MAX_OUTPUT_CHARS);
    const sessionId = await runs.latestSessionId(task.id);
    const worktreePath = worktrees.worktreePath(project, task);
    const prompt = renderPrompt('verify-fix', { check: `\`${check.name}\` (${check.url})`, output: log, attempt: 1, maxAttempts: 1 });
    const options = { worktreePath, prompt, turnLimit, timeoutMs };

    const run = await runs.create({ taskId: task.id, stage: 'verifying', checkName: check.name });
    let result;
    try {
      ({ result } = await recordEvents(runs, run.id, sessionId ? agent.resume(sessionId, options) : agent.run(options)));
    } catch (err) {
      result = failed(errorMessage(err));
    }
    if ((await runs.finish(run.id, result)).status === 'succeeded') {
      await gitHost.push(worktreePath, worktrees.branchName(task));
    }
  }

  async function checkTask(task: Task): Promise<void> {
    const project = await projects.findById(task.projectId);
    if (!project) throw new Error(`project ${String(task.projectId)} not found`);
    const [owner, repo] = splitRepo(project.githubRepo);
    const pr = await gitHost.getPRByBranch(owner, repo, worktrees.branchName(task));
    if (!pr) return;

    if (pr.state !== 'open') {
      await tasks.updateStatus(task.id, pr.state === 'merged' ? 'done' : 'rejected');
      if (existsSync(worktrees.worktreePath(project, task))) await worktrees.remove(project, task);
    } else if (pr.checksStatus === 'failed') {
      await fixCheck(task, project, pr);
    }
  }

  return {
    /** One poll. Call it periodically from the worker loop, between jobs, so agent runs stay one at a time. */
    async checkPRs(): Promise<void> {
      for (const task of await tasks.findByStatus('review')) {
        try {
          await checkTask(task);
        } catch (err) {
          // One broken task (gh down, bad repo name) must not stop the others.
          console.error(`PR watcher: task ${String(task.id)}:`, errorMessage(err));
        }
      }
    },
  };
}
