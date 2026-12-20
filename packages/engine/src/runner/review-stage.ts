import type { Db } from '../db/connection.js';
import type { Project } from '../db/repositories/project-repository.js';
import { createReviewRepository, type NewReviewDecision } from '../db/repositories/review-repository.js';
import { createRunRepository, type RunResult } from '../db/repositories/run-repository.js';
import { createTaskRepository, type Task } from '../db/repositories/task-repository.js';
import { reviewJudgment, type Finding } from '../db/schema.js';
import { renderPrompt } from '../prompts.js';
import type { AgentDriver } from './agent-driver.js';
import type { GitHost, PR } from './git-host.js';
import { errorMessage, failed, recordEvents } from './task-runner.js';
import { runChecks } from './verify-loop.js';
import type { createWorktreeManager } from './worktree-manager.js';

export interface ReviewStageOptions {
  agent: AgentDriver;
  gitHost: GitHost;
  worktrees: ReturnType<typeof createWorktreeManager>;
  turnLimit: number;
  timeoutMs: number;
}

/** Parses the JSON value the agent's message ends with; prose and a code fence may come before it. */
export function parseTrailingJson(message: string): unknown {
  const text = message.trim().replace(/```$/, '').trimEnd();
  // The earliest opener that parses to the end is the outermost value, so braces in prose do not matter.
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== '{' && text[i] !== '[') continue;
    try {
      return JSON.parse(text.slice(i));
    } catch {
      // not the start of the trailing value
    }
  }
  throw new Error('agent output has no trailing JSON');
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

export function parseReview(message: string): { reviewUrl: string | null; findings: Finding[] } {
  const output = parseTrailingJson(message);
  const { reviewUrl, findings } = isObject(output) ? output : {};
  if (!Array.isArray(findings)) throw new Error('review output has no findings array');
  for (const f of findings) {
    if (!isObject(f) || typeof f.path !== 'string' || typeof f.line !== 'number' || typeof f.severity !== 'string' || typeof f.comment !== 'string') {
      throw new Error(`review output has an invalid finding: ${JSON.stringify(f)}`);
    }
  }
  return { reviewUrl: typeof reviewUrl === 'string' ? reviewUrl : null, findings: findings as Finding[] };
}

export function parseDecisions(message: string): Pick<NewReviewDecision, 'finding' | 'judgment' | 'reason'>[] {
  const output = parseTrailingJson(message);
  if (!Array.isArray(output)) throw new Error('review fix output is not a JSON array');
  return output.map((d: unknown) => {
    if (!isObject(d) || typeof d.finding !== 'string' || typeof d.reason !== 'string' || !reviewJudgment.enumValues.includes(d.judgment as never)) {
      throw new Error(`review fix output has an invalid decision: ${JSON.stringify(d)}`);
    }
    return { finding: d.finding, judgment: d.judgment as NewReviewDecision['judgment'], reason: d.reason };
  });
}

/**
 * Review rounds on an open PR for a task in `reviewing`. Each round is a fresh reviewer run that posts one
 * GitHub review; with findings, a fix run judges every open thread, fixes, answers and resolves, and the
 * factory runs the checks and pushes its commit. Rejected findings go to the next reviewer. The stage ends after a clean round
 * or the project's round limit and moves the task to `review`. A failed run, invalid output or a failing check
 * after a fix fails the task.
 */
export function createReviewStage(db: Db, { agent, gitHost, worktrees, turnLimit, timeoutMs }: ReviewStageOptions) {
  const tasks = createTaskRepository(db);
  const runs = createRunRepository(db);
  const reviews = createReviewRepository(db);

  /** One `reviewing` run; returns the parsed output, or null after failing the run and the task. */
  async function step<T>(task: Task, worktreePath: string, prompt: string, parse: (message: string) => T | Promise<T>) {
    const run = await runs.create({ taskId: task.id, stage: 'reviewing' });
    let result: RunResult = failed('');
    let output: T | undefined;
    try {
      const recorded = await recordEvents(runs, run.id, agent.run({ worktreePath, prompt, turnLimit, timeoutMs }));
      result = recorded.result;
      if (result.status === 'succeeded') output = await parse(recorded.message);
    } catch (err) {
      result = { ...result, status: 'failed', exitReason: errorMessage(err) };
    }
    await runs.finish(run.id, result);
    if (output === undefined) {
      await tasks.updateStatus(task.id, 'failed');
      return null;
    }
    return { runId: run.id, output };
  }

  return {
    async review(task: Task, project: Project, pr: PR): Promise<boolean> {
      await tasks.setPrUrl(task.id, pr.url);
      const worktreePath = worktrees.worktreePath(project, task);
      for (let round = 1; round <= project.maxReviewRounds; round++) {
        const rejected = await reviews.listRejected(task.id);
        const decisions = rejected.map((d) => `- ${d.finding} (${d.judgment}: ${d.reason})`).join('\n') || 'None';
        const vars = { round, pr: pr.url, title: task.title, description: task.description, decisions };
        const reviewed = await step(task, worktreePath, renderPrompt('review', vars), parseReview);
        if (!reviewed) return false;
        const { reviewUrl, findings } = reviewed.output;
        await reviews.addRound({ taskId: task.id, runId: reviewed.runId, round, reviewUrl, findings });
        if (!findings.length) break;

        const list = findings.map((f) => `- \`${f.path}:${String(f.line)}\` (${f.severity}): ${f.comment}`).join('\n');
        const fixed = await step(task, worktreePath, renderPrompt('review-fix', { round, pr: pr.url, findings: list }), async (message) => {
          const decisions = parseDecisions(message);
          const failure = await runChecks(project.checkCommands, worktreePath, timeoutMs);
          if (failure) throw new Error(`check \`${failure.command}\` failed after the review fix:\n${failure.output}`);
          return decisions;
        });
        if (!fixed) return false;
        await reviews.addDecisions(fixed.output.map((d) => ({ ...d, taskId: task.id, round })));
        await gitHost.push(worktreePath, worktrees.branchName(task));
      }
      await tasks.updateStatus(task.id, 'review');
      return true;
    },
  };
}
