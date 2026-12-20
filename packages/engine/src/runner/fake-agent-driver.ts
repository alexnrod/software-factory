import { readFile } from 'node:fs/promises';
import { AgentTimeoutError, type AgentDriver, type RunEvent, type RunOptions } from './agent-driver.js';

/**
 * Replays a recorded stream: a JSON array of RunEvent. A recording without a `result` event is a
 * killed session, so the fake throws AgentTimeoutError after the last event, as the real driver does.
 */
export class FakeAgentDriver implements AgentDriver {
  constructor(private readonly fixturePath: string) {}

  run(options: RunOptions): AsyncGenerator<RunEvent> {
    return this.replay(options.timeoutMs);
  }

  // shortcut: resume replays the same fixture; take a fixture per call once the verify loop needs it.
  resume(_sessionId: string, options: RunOptions): AsyncGenerator<RunEvent> {
    return this.replay(options.timeoutMs);
  }

  private async *replay(timeoutMs: number): AsyncGenerator<RunEvent> {
    const events = JSON.parse(await readFile(this.fixturePath, 'utf-8')) as RunEvent[];
    yield* events;
    if (!events.some((event) => event.type === 'result')) throw new AgentTimeoutError(timeoutMs);
  }
}
