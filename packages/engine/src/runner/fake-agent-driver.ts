import { readFile } from 'node:fs/promises';
import { AgentTimeoutError, type AgentDriver, type RunEvent, type RunOptions } from './agent-driver.js';

/**
 * Replays a recorded stream: a JSON array of RunEvent. A recording without a `result` event is a
 * killed session, so the fake throws AgentTimeoutError after the last event, as the real driver does.
 * Given several fixtures, each run or resume replays the next one; the last one repeats.
 */
export class FakeAgentDriver implements AgentDriver {
  private readonly fixturePaths: string[];
  /** The prompt of every run and resume, in order. */
  prompts: string[] = [];
  /** The readDirs of every run and resume, in order. */
  readDirs: string[][] = [];

  constructor(fixturePath: string | string[]) {
    this.fixturePaths = [fixturePath].flat();
  }

  run(options: RunOptions): AsyncGenerator<RunEvent> {
    return this.replay(options);
  }

  resume(_sessionId: string, options: RunOptions): AsyncGenerator<RunEvent> {
    return this.replay(options);
  }

  private async *replay({ prompt, timeoutMs, readDirs = [] }: RunOptions): AsyncGenerator<RunEvent> {
    const fixturePath = this.fixturePaths[Math.min(this.prompts.length, this.fixturePaths.length - 1)] ?? '';
    this.prompts.push(prompt);
    this.readDirs.push(readDirs);
    const events = JSON.parse(await readFile(fixturePath, 'utf-8')) as RunEvent[];
    yield* events;
    if (!events.some((event) => event.type === 'result')) throw new AgentTimeoutError(timeoutMs);
  }
}
