// Manual smoke test of the real agent driver; run by Alex only, never by tests.
// npm run build && CLAUDE_CODE_OAUTH_TOKEN=... node packages/engine/dist/smoke/agent-smoke.js
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RunEvent } from '../runner/agent-driver.js';
import { ClaudeAgentDriver } from '../runner/claude-agent-driver.js';

const dir = mkdtempSync(join(tmpdir(), 'agent-smoke-'));
writeFileSync(join(dir, 'README.txt'), 'pong\n');
const driver = new ClaudeAgentDriver();
const options = { worktreePath: dir, turnLimit: 3, timeoutMs: 120_000 };

async function print(stream: AsyncGenerator<RunEvent>): Promise<RunEvent[]> {
  const events: RunEvent[] = [];
  for await (const event of stream) {
    console.log(JSON.stringify(event));
    events.push(event);
  }
  return events;
}

const first = await print(driver.run({ ...options, prompt: 'Read README.txt and reply with its first word only.' }));
const result = first.find((e) => e.type === 'result');
if (!first.some((e) => e.type === 'tool_use') || !result) throw new Error('expected a tool_use and a result event');

const second = await print(driver.resume(result.sessionId, { ...options, prompt: 'Repeat the word you read, nothing else.' }));
const answer = second.findLast((e) => e.type === 'assistant');
if (!answer?.message.includes('pong')) throw new Error('the resumed session did not remember the word');
console.log(`smoke passed in ${dir}`);
