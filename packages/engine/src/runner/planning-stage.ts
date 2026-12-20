import type { Db } from '../db/connection.js';
import { readinessStatus } from '../db/schema.js';
import { createRunRepository, type Run } from '../db/repositories/run-repository.js';
import { createTaskRepository, type Task } from '../db/repositories/task-repository.js';
import type { RunJob } from '../jobs/queue.js';
import { renderPrompt } from '../prompts.js';
import type { createTaskRunner } from './task-runner.js';

const READINESS = readinessStatus.enumValues;

export const planningPrompt = (task: Pick<Task, 'title' | 'description'>) =>
  renderPrompt('planning', { title: task.title, description: task.description });

/** Reads the plan JSON from the agent's last message; the agent may wrap it in prose or a code fence. */
export function parsePlan(message: string): Pick<Task, 'plan' | 'readinessStatus' | 'readinessReasons'> {
  // The last `{"plan"` starts the object, so braces in the prose before it do not matter.
  const start = [...message.matchAll(/\{\s*"plan"/g)].at(-1)?.index ?? -1;
  const json = start < 0 ? '' : message.slice(start, message.lastIndexOf('}') + 1);
  let output: unknown;
  try {
    output = JSON.parse(json);
  } catch {
    throw new Error('planning output has no JSON object');
  }
  const { plan, status, reasons } = (output ?? {}) as Record<string, unknown>;
  if (typeof plan !== 'string' || !plan.trim()) throw new Error('planning output has no plan');
  const readinessStatus = READINESS.find((s) => s === status);
  if (!readinessStatus) throw new Error(`planning output has an invalid status: ${String(status)}`);
  if (!Array.isArray(reasons) || !reasons.every((r) => typeof r === 'string')) {
    throw new Error('planning output reasons must be a list of strings');
  }
  return { plan, readinessStatus, readinessReasons: reasons };
}

/**
 * Runs a planning job, stores the plan and readiness on the task and moves it to
 * awaiting_approval. Output without a valid plan fails the run and the task.
 */
export function createPlanningStage(db: Db, runner: ReturnType<typeof createTaskRunner>) {
  const tasks = createTaskRepository(db);
  const runs = createRunRepository(db);

  return {
    async plan(job: RunJob): Promise<Run> {
      const run = await runner.execute(job);
      if (run.status !== 'succeeded') return run;

      const last = (await runs.listEvents(run.id)).findLast((e) => e.eventType === 'assistant');
      try {
        const message = (last?.payload as { message?: unknown } | undefined)?.message;
        await tasks.storePlan(job.taskId, parsePlan(typeof message === 'string' ? message : ''));
        return run;
      } catch (err) {
        const exitReason = err instanceof Error ? err.message : String(err);
        const failedRun = await runs.finish(run.id, { status: 'failed', cost: run.cost, tokens: run.tokens, exitReason });
        await tasks.updateStatus(job.taskId, 'failed');
        return failedRun;
      }
    },
  };
}
