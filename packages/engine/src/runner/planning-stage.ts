import type { Db } from '../db/connection.js';
import { createRunRepository, type Run } from '../db/repositories/run-repository.js';
import { createTaskRepository, type Task } from '../db/repositories/task-repository.js';
import type { RunJob } from '../jobs/queue.js';
import type { createTaskRunner } from './task-runner.js';

const READINESS = ['ready', 'needs_clarification', 'blocked'] as const;

// shortcut: inline prompt, move it to packages/engine/prompts/ with the prompt templates (task 28).
export const planningPrompt = (task: Pick<Task, 'title' | 'description'>) => `Apply the ponytail skill.

Analyze the following task and the current codebase. Do not change any files.

Task: ${task.title}
Description: ${task.description}

Provide:
1. A step-by-step implementation plan
2. Files that will be created or modified
3. Potential risks or blockers
4. A readiness assessment: ready, needs_clarification or blocked

End with one JSON object and nothing after it:
{"plan": "<steps, files, risks as Markdown>", "readiness": "ready" | "needs_clarification" | "blocked", "notes": "<why>"}`;

/** Reads the plan JSON from the agent's last message; the agent may wrap it in prose or a code fence. */
export function parsePlan(message: string): { plan: string; readinessAssessment: string } {
  // The last `{"plan"` starts the object, so braces in the prose before it do not matter.
  const start = [...message.matchAll(/\{\s*"plan"/g)].at(-1)?.index ?? -1;
  const json = start < 0 ? '' : message.slice(start, message.lastIndexOf('}') + 1);
  let output: unknown;
  try {
    output = JSON.parse(json);
  } catch {
    throw new Error('planning output has no JSON object');
  }
  const { plan, readiness, notes } = (output ?? {}) as Record<string, unknown>;
  if (typeof plan !== 'string' || !plan.trim()) throw new Error('planning output has no plan');
  if (!READINESS.includes(readiness as (typeof READINESS)[number])) {
    throw new Error(`planning output has an invalid readiness: ${String(readiness)}`);
  }
  const readinessAssessment = typeof notes === 'string' && notes ? `${String(readiness)}: ${notes}` : String(readiness);
  return { plan, readinessAssessment };
}

/**
 * Runs a planning job, stores the plan and readiness assessment on the task and moves it to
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
