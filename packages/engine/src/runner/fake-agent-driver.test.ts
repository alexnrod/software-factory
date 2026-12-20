import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AgentTimeoutError, type RunEvent } from './agent-driver.js';
import { FakeAgentDriver } from './fake-agent-driver.js';

const fixture = (name: string) => path.join(import.meta.dirname, '../../fixtures/agent', `${name}.json`);
const options = { worktreePath: '/unused', prompt: 'p', turnLimit: 10, timeoutMs: 500 };

async function collect(stream: AsyncGenerator<RunEvent>) {
  const events: RunEvent[] = [];
  for await (const event of stream) events.push(event);
  return events;
}

describe('FakeAgentDriver', () => {
  it('yields every event of a successful run in order, ending with the result', async () => {
    const events = await collect(new FakeAgentDriver(fixture('success')).run(options));
    expect(events.map((e) => e.type)).toEqual([
      'assistant', 'tool_use', 'tool_result', 'tool_use', 'tool_result', 'assistant', 'result',
    ]);
    expect(events.at(-1)).toMatchObject({ type: 'result', cost: 0.0412, tokens: 5310 });
  });

  it('replays a failed run with its error event and result', async () => {
    const events = await collect(new FakeAgentDriver(fixture('failure')).run(options));
    expect(events.map((e) => e.type)).toEqual(['assistant', 'tool_use', 'tool_result', 'error', 'result']);
  });

  it('throws AgentTimeoutError after the partial stream of a timed-out run', async () => {
    const seen: RunEvent[] = [];
    const replay = async () => {
      for await (const event of new FakeAgentDriver(fixture('timeout')).run(options)) seen.push(event);
    };
    await expect(replay()).rejects.toThrow(AgentTimeoutError);
    expect(seen).toHaveLength(2);
  });

  it('treats an empty recording as a timeout with no events', async () => {
    const empty = path.join(mkdtempSync(path.join(tmpdir(), 'fake-agent-')), 'empty.json');
    writeFileSync(empty, '[]');
    await expect(collect(new FakeAgentDriver(empty).run(options))).rejects.toThrow('500 ms');
  });

  it('replays the fixture on resume', async () => {
    const events = await collect(new FakeAgentDriver(fixture('success')).resume('session', { ...options, prompt: 'fix it' }));
    expect(events.at(-1)?.type).toBe('result');
  });
});
