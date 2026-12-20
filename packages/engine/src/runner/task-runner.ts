import { existsSync } from 'node:fs';
import type { Db } from '../db/connection.js';
import { createProjectRepository } from '../db/repositories/project-repository.js';
import { createRunRepository, type Run, type RunResult } from '../db/repositories/run-repository.js';
import { createTaskRepository } from '../db/repositories/task-repository.js';
import type { RunJob } from '../jobs/queue.js';
import type { AgentDriver } from './agent-driver.js';
import type { createWorktreeManager } from './worktree-manager.js';

export interface TaskRunnerOptions {
  agent: AgentDriver;
  worktrees: ReturnType<typeof createWorktreeManager>;
  turnLimit: number;
  timeoutMs: number;
}

/**
 * Runs one queued job: worktree, agent session, every event into run_events, result on the run.
 * The task must already be in the job's stage. A failed run moves the task to `failed`; a successful
 * implementing run moves it to `verifying`. A successful planning run leaves the task in `planning`,
 * because the planning stage stores the plan first.
 */
export function createTaskRunner(db: Db, { agent, worktrees, turnLimit, timeoutMs }: TaskRunnerOptions) {
  const projects = createProjectRepository(db);
  const tasks = createTaskRepository(db);
  const runs = createRunRepository(db);

  return {
    async execute({ taskId, stage, runId }: RunJob): Promise<Run> {
      const task = await tasks.findById(taskId);
      if (!task) return runs.finish(runId, failed(`task ${String(taskId)} not found`));
      // Only the stage's own state may start a run: an unapproved task never reaches implementing.
      if (task.status !== stage) {
        return runs.finish(runId, failed(`task is ${task.status}, run stage is ${stage}`));
      }

      let result: RunResult;
      try {
        const project = await projects.findById(task.projectId);
        if (!project) throw new Error(`project ${String(task.projectId)} not found`);
        // Planning already created the worktree; the implementing run continues in it.
        const worktreePath = existsSync(worktrees.worktreePath(project, task))
          ? worktrees.worktreePath(project, task)
          : await worktrees.create(project, task);

        result = failed('agent ended without a result event');
        let error: string | undefined;
        let sequence = 0;
        const prompt = task.description ? `${task.title}\n\n${task.description}` : task.title;
        for await (const event of agent.run({ worktreePath, prompt, turnLimit, timeoutMs })) {
          await runs.appendEvent({ runId, sequence: sequence++, eventType: event.type, payload: event });
          if (event.type === 'error') error ??= event.message;
          if (event.type === 'result') {
            result = { status: 'succeeded', cost: event.cost, tokens: event.tokens, exitReason: null };
          }
        }
        if (error !== undefined) result = { ...result, status: 'failed', exitReason: error };
      } catch (err) {
        result = failed(err instanceof Error ? err.message : String(err));
      }

      const run = await runs.finish(runId, result);
      if (run.status === 'failed') await tasks.updateStatus(taskId, 'failed');
      else if (stage === 'implementing') await tasks.updateStatus(taskId, 'verifying');
      return run;
    },
  };
}

function failed(exitReason: string): RunResult {
  return { status: 'failed', cost: null, tokens: null, exitReason };
}
