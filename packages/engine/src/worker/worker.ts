import { createAttachmentStore } from '../attachments.js';
import type { Db } from '../db/connection.js';
import { createProjectRepository } from '../db/repositories/project-repository.js';
import { createRunRepository } from '../db/repositories/run-repository.js';
import { createTaskRepository } from '../db/repositories/task-repository.js';
import { canTransition } from '../domain/task-state-machine.js';
import type { RunHandler, RunJob } from '../jobs/queue.js';
import type { AgentDriver } from '../runner/agent-driver.js';
import type { GitHost } from '../runner/git-host.js';
import { createPlanningStage } from '../runner/planning-stage.js';
import { createPRManager } from '../runner/pr-manager.js';
import { createReviewStage } from '../runner/review-stage.js';
import { createTaskRunner, errorMessage } from '../runner/task-runner.js';
import { createVerifyLoop } from '../runner/verify-loop.js';
import { createWorktreeManager } from '../runner/worktree-manager.js';
import type { WorkerConfig } from './config.js';

export interface WorkerOptions {
  agent: AgentDriver;
  gitHost: GitHost;
  config: WorkerConfig;
  log?: (line: string) => void;
}

/**
 * The handler for `processRuns`. A planning job runs the planning stage; an implementing job runs the task
 * runner, verify loop, PR manager and review stage, and stops when a stage leaves the task outside the next
 * stage's state. A thrown error fails the job's run and the task; the handler itself never throws for it.
 */
export function createWorker(db: Db, { agent, gitHost, config, log = console.log }: WorkerOptions): RunHandler {
  const tasks = createTaskRepository(db);
  const projects = createProjectRepository(db);
  const runs = createRunRepository(db);
  const limits = { turnLimit: config.turnLimit, timeoutMs: config.timeoutMs };
  const worktrees = createWorktreeManager(config.worktreeDir);
  const runner = createTaskRunner(db, { agent, worktrees, ...limits, attachments: createAttachmentStore(config.attachmentsDir) });
  const planning = createPlanningStage(db, runner);
  const verifyLoop = createVerifyLoop(db, { agent, ...limits, maxAttempts: config.verifyMaxAttempts });
  const prs = createPRManager(gitHost, worktrees);
  const review = createReviewStage(db, { agent, gitHost, worktrees, ...limits });

  async function implement(job: RunJob): Promise<void> {
    if ((await runner.execute(job)).status !== 'succeeded') return;
    const task = await tasks.findById(job.taskId);
    if (task?.status !== 'verifying') return;
    const project = await projects.findById(task.projectId);
    if (!project) throw new Error(`project ${String(task.projectId)} not found`);
    const sessionId = await runs.latestSessionId(task.id);
    if (!sessionId) throw new Error('implementing run has no session to resume');
    if (!(await verifyLoop.verify(task, project, worktrees.worktreePath(project, task), sessionId))) return;
    await review.review(task, project, await prs.open(task, project));
  }

  return async (job) => {
    const label = `T-${String(job.taskId)} ${job.stage} run ${String(job.runId)}`;
    const started = Date.now();
    log(`${label} started`);
    let outcome: string;
    try {
      await (job.stage === 'planning' ? planning.plan(job) : implement(job));
      outcome = (await tasks.findById(job.taskId))?.status ?? 'task gone';
    } catch (err) {
      outcome = `failed: ${errorMessage(err)}`;
      const run = await runs.findById(job.runId);
      await runs.finish(job.runId, { status: 'failed', cost: run?.cost ?? null, tokens: run?.tokens ?? null, exitReason: errorMessage(err) });
      const task = await tasks.findById(job.taskId);
      if (task && canTransition(task.status, 'failed')) await tasks.updateStatus(task.id, 'failed');
    }
    log(`${label} ended: ${outcome} in ${String(Math.round((Date.now() - started) / 1000))}s`);
  };
}
