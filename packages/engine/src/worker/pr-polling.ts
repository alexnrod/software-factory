import type { RunHandler } from '../jobs/queue.js';
import { errorMessage } from '../runner/task-runner.js';

/**
 * Runs `checkPRs` every `intervalMs` and jobs through one lock: a poll that comes while a job (or another
 * poll) holds it is skipped, and a job waits for a running poll. Wrap the `processRuns` handler with it.
 */
export function withPRPolling(handler: RunHandler, checkPRs: () => Promise<void>, intervalMs: number) {
  let busy: Promise<void> | undefined;

  async function exclusive(fn: () => Promise<void>): Promise<void> {
    while (busy) await busy.catch(() => undefined);
    const current = fn();
    busy = current;
    try {
      await current;
    } finally {
      // Clear only our own lock, never one a waiter has already taken.
      if (busy === current) busy = undefined;
    }
  }

  const timer = setInterval(() => {
    if (busy) return;
    exclusive(checkPRs).catch((err: unknown) => {
      console.error('PR watcher:', errorMessage(err));
    });
  }, intervalMs);

  const run: RunHandler = (job) => exclusive(() => handler(job));
  return {
    handler: run,
    /** Stops polling and waits for a poll or job that is still running. */
    stop: async () => {
      clearInterval(timer);
      while (busy) await busy.catch(() => undefined);
    },
  };
}
