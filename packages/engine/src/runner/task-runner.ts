import { existsSync } from 'node:fs';
import path from 'node:path';
import { type AttachmentStore, withAttachments } from '../attachments.js';
import type { Db } from '../db/connection.js';
import { createProjectRepository } from '../db/repositories/project-repository.js';
import { createRunRepository, type Run, type RunResult } from '../db/repositories/run-repository.js';
import { createTaskRepository } from '../db/repositories/task-repository.js';
import type { RunJob } from '../jobs/queue.js';
import type { AgentDriver, RunEvent } from './agent-driver.js';
import { renderPrompt } from '../prompts.js';
import { planningPrompt } from './planning-stage.js';
import { assertPonytail } from './ponytail-check.js';
import type { createWorktreeManager } from './worktree-manager.js';

export interface TaskRunnerOptions {
  agent: AgentDriver;
  worktrees: ReturnType<typeof createWorktreeManager>;
  turnLimit: number;
  timeoutMs: number;
  /** Without it the agent gets no attachments. */
  attachments?: AttachmentStore;
}

/**
 * Runs one queued job: worktree, agent session, every event into run_events, result on the run.
 * The task must already be in the job's stage. A failed run moves the task to `failed`; a successful
 * implementing run moves it to `verifying`. A successful planning run leaves the task in `planning`,
 * because the planning stage stores the plan first.
 */
export function createTaskRunner(db: Db, { agent, worktrees, turnLimit, timeoutMs, attachments }: TaskRunnerOptions) {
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

        assertPonytail(worktreePath);

        const prompt =
          stage === 'planning'
            ? planningPrompt(task)
            : renderPrompt('implementation', { title: task.title, description: task.description, plan: task.plan ?? 'None' });
        const files = (await attachments?.forTask(task)) ?? [];
        const readDirs = [...new Set(files.map((f) => path.dirname(f)))];
        const options = { worktreePath, prompt: withAttachments(prompt, files), turnLimit, timeoutMs, readDirs };
        ({ result } = await recordEvents(runs, runId, agent.run(options)));
      } catch (err) {
        result = failed(errorMessage(err));
      }

      const run = await runs.finish(runId, result);
      if (run.status === 'failed') await tasks.updateStatus(taskId, 'failed');
      else if (stage === 'implementing') await tasks.updateStatus(taskId, 'verifying');
      return run;
    },
  };
}

/**
 * Stores every event of an agent stream on the run and returns the run's result. An error event fails
 * the run; a stream without a result event fails it too. Thrown errors (e.g. a timeout) propagate.
 * `message` is the agent's last assistant message, where stages read the agent's JSON output.
 */
export async function recordEvents(
  runs: ReturnType<typeof createRunRepository>,
  runId: number,
  events: AsyncGenerator<RunEvent>,
): Promise<{ result: RunResult; sessionId?: string; message: string }> {
  let result = failed('agent ended without a result event');
  let sessionId: string | undefined;
  let message = '';
  let error: string | undefined;
  let sequence = 0;
  for await (const event of events) {
    await runs.appendEvent({ runId, sequence: sequence++, eventType: event.type, payload: event });
    if (event.type === 'assistant') message = event.message;
    if (event.type === 'error') error ??= event.message;
    if (event.type === 'result') {
      result = { status: 'succeeded', cost: event.cost, tokens: event.tokens, exitReason: null };
      sessionId = event.sessionId;
    }
  }
  if (error !== undefined) result = { ...result, status: 'failed', exitReason: error };
  return { result, sessionId, message };
}

export const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

export function failed(exitReason: string): RunResult {
  return { status: 'failed', cost: null, tokens: null, exitReason };
}
