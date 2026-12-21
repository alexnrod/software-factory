import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { RunJob } from '../jobs/queue.js';
import { withPRPolling } from './pr-polling.js';

const job: RunJob = { taskId: 1, stage: 'planning', runId: 1 };

/** A promise plus its resolver, to hold a job or a poll open. */
function gate() {
  let open: () => void = () => undefined;
  const promise = new Promise<void>((r) => (open = r));
  return { promise, open };
}

let stop: () => Promise<void> = () => Promise.resolve();
beforeEach(() => vi.useFakeTimers());
afterEach(async () => {
  await stop();
  vi.useRealTimers();
});

it('polls on the interval and skips a poll while a job runs', async () => {
  const jobGate = gate();
  const checkPRs = vi.fn(() => Promise.resolve());
  const polling = withPRPolling(() => jobGate.promise, checkPRs, 1000);
  stop = polling.stop;

  await vi.advanceTimersByTimeAsync(1000);
  expect(checkPRs).toHaveBeenCalledTimes(1);

  const running = polling.handler(job);
  await vi.advanceTimersByTimeAsync(3000);
  expect(checkPRs).toHaveBeenCalledTimes(1);

  jobGate.open();
  await running;
  await vi.advanceTimersByTimeAsync(1000);
  expect(checkPRs).toHaveBeenCalledTimes(2);
});

it('starts a job only after the running poll ends', async () => {
  const pollGate = gate();
  const order: string[] = [];
  const checkPRs = vi.fn(async () => {
    order.push('poll start');
    await pollGate.promise;
    order.push('poll end');
  });
  const polling = withPRPolling(async () => {
    order.push('job');
    await Promise.resolve();
  }, checkPRs, 1000);
  stop = polling.stop;

  await vi.advanceTimersByTimeAsync(1000);
  const running = polling.handler(job);
  await vi.advanceTimersByTimeAsync(0);
  expect(order).toEqual(['poll start']);

  pollGate.open();
  await running;
  expect(order).toEqual(['poll start', 'poll end', 'job']);
});

it('keeps polling after a poll throws', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const checkPRs = vi.fn().mockRejectedValueOnce(new Error('db down')).mockResolvedValue(undefined);
  stop = withPRPolling(() => Promise.resolve(), checkPRs, 1000).stop;

  await vi.advanceTimersByTimeAsync(2000);
  expect(error).toHaveBeenCalledWith('PR watcher:', 'db down');
  expect(checkPRs).toHaveBeenCalledTimes(2);
  error.mockRestore();
});

it('stop waits for the running poll', async () => {
  const pollGate = gate();
  const polling = withPRPolling(() => Promise.resolve(), () => pollGate.promise, 1000);
  await vi.advanceTimersByTimeAsync(1000);
  let stopped = false;
  const stopping = polling.stop().then(() => (stopped = true));
  await vi.advanceTimersByTimeAsync(0);
  expect(stopped).toBe(false);

  pollGate.open();
  await stopping;
  expect(stopped).toBe(true);
});
