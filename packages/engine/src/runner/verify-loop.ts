import { exec } from 'node:child_process';
import { promisify } from 'node:util';
import type { Db } from '../db/connection.js';
import type { Project } from '../db/repositories/project-repository.js';
import { createRunRepository } from '../db/repositories/run-repository.js';
import { createTaskRepository, type Task } from '../db/repositories/task-repository.js';
import { renderPrompt } from '../prompts.js';
import type { AgentDriver } from './agent-driver.js';
import { errorMessage, failed, recordEvents } from './task-runner.js';

const sh = promisify(exec);
// shortcut: only the tail of a long check log goes back to the agent; send a file path if the tail is not enough.
export const MAX_OUTPUT_CHARS = 20_000;

export interface VerifyLoopOptions {
  agent: AgentDriver;
  turnLimit: number;
  timeoutMs: number;
  maxAttempts?: number;
}

/** Runs the check commands in order; returns the first failure (a timeout counts) with its output. */
export async function runChecks(commands: string[], cwd: string, timeoutMs: number): Promise<{ command: string; output: string } | null> {
  for (const command of commands) {
    try {
      await sh(command, { cwd, timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 });
    } catch (err) {
      const { stdout = '', stderr = '' } = err as { stdout?: string; stderr?: string };
      const output = `${stdout}${stderr}` || errorMessage(err);
      return { command, output: output.slice(-MAX_OUTPUT_CHARS) };
    }
  }
  return null;
}

/**
 * Verifies a task in `verifying`: runs the checks up to maxAttempts times and resumes the agent session
 * with the failing output between attempts. Each resume is a `verifying` run. Passing checks move the
 * task to `reviewing`; the last failed attempt or a failed resume moves it to `failed`.
 */
export function createVerifyLoop(db: Db, { agent, turnLimit, timeoutMs, maxAttempts = 3 }: VerifyLoopOptions) {
  const tasks = createTaskRepository(db);
  const runs = createRunRepository(db);

  return {
    async verify(task: Task, project: Project, worktreePath: string, sessionId: string): Promise<boolean> {
      for (let attempt = 1; ; attempt++) {
        await tasks.setAttemptCount(task.id, attempt);
        const failure = await runChecks(project.checkCommands, worktreePath, timeoutMs);
        if (!failure) {
          await tasks.updateStatus(task.id, 'reviewing');
          return true;
        }
        if (attempt >= maxAttempts) break;

        const run = await runs.create({ taskId: task.id, stage: 'verifying' });
        const prompt = renderPrompt('verify-fix', { check: `\`${failure.command}\``, output: failure.output, attempt, maxAttempts });
        let result;
        try {
          let next: string | undefined;
          ({ result, sessionId: next } = await recordEvents(
            runs, run.id, agent.resume(sessionId, { worktreePath, prompt, turnLimit, timeoutMs }),
          ));
          sessionId = next ?? sessionId;
        } catch (err) {
          result = failed(errorMessage(err));
        }
        if ((await runs.finish(run.id, result)).status === 'failed') break;
      }
      await tasks.updateStatus(task.id, 'failed');
      return false;
    },
  };
}
