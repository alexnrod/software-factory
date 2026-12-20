import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AgentTimeoutError, type RunEvent } from './agent-driver.js';
import { ClaudeAgentDriver, parseStreamLine } from './claude-agent-driver.js';

const init = { type: 'system', subtype: 'init', session_id: 's-1', tools: ['Read'] };
const assistant = {
  type: 'assistant',
  message: {
    content: [
      { type: 'text', text: 'Reading the file.' },
      { type: 'tool_use', id: 't1', name: 'Read', input: { file_path: 'README.txt' } },
    ],
  },
  session_id: 's-1',
};
const toolResult = {
  type: 'user',
  message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: [{ type: 'text', text: 'pong' }] }] },
};
const success = {
  type: 'result',
  subtype: 'success',
  is_error: false,
  result: 'pong',
  session_id: 's-1',
  total_cost_usd: 0.012,
  usage: { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 100, cache_read_input_tokens: 1000 },
};

describe('parseStreamLine', () => {
  it('maps assistant, tool and result lines and skips the rest', () => {
    expect(parseStreamLine(JSON.stringify(init))).toEqual([]);
    expect(parseStreamLine(JSON.stringify(assistant))).toEqual([
      { type: 'assistant', message: 'Reading the file.' },
      { type: 'tool_use', tool: 'Read', input: { file_path: 'README.txt' } },
    ]);
    expect(parseStreamLine(JSON.stringify(toolResult))).toEqual([{ type: 'tool_result', output: 'pong' }]);
    expect(parseStreamLine(JSON.stringify(success))).toEqual([
      { type: 'result', cost: 0.012, tokens: 1115, sessionId: 's-1' },
    ]);
  });

  it('keeps a string tool result as is', () => {
    const line = { type: 'user', message: { content: [{ type: 'tool_result', content: 'ok' }] } };
    expect(parseStreamLine(JSON.stringify(line))).toEqual([{ type: 'tool_result', output: 'ok' }]);
  });

  it('reports a failed result as an error before the result', () => {
    const line = { type: 'result', subtype: 'error_max_turns', is_error: true, session_id: 's-2', total_cost_usd: 0.5 };
    expect(parseStreamLine(JSON.stringify(line))).toEqual([
      { type: 'error', message: 'error_max_turns' },
      { type: 'result', cost: 0.5, tokens: 0, sessionId: 's-2' },
    ]);
  });
});

describe('ClaudeAgentDriver', () => {
  let dir: string;
  const token = process.env.CLAUDE_CODE_OAUTH_TOKEN;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'claude-driver-'));
    process.env.CLAUDE_CODE_OAUTH_TOKEN = 'test-token';
  });

  afterEach(() => {
    if (token === undefined) delete process.env.CLAUDE_CODE_OAUTH_TOKEN;
    else process.env.CLAUDE_CODE_OAUTH_TOKEN = token;
  });

  /** A stand-in for the claude binary: records its arguments and working directory, then runs `body`. */
  function stub(body: string): string {
    const path = join(dir, 'claude');
    writeFileSync(path, `#!/bin/sh\nprintf '%s\\n' "$PWD" "$@" > "${dir}/args"\n${body}\n`);
    chmodSync(path, 0o755);
    return path;
  }

  async function collect(stream: AsyncGenerator<RunEvent>): Promise<RunEvent[]> {
    const events: RunEvent[] = [];
    for await (const event of stream) events.push(event);
    return events;
  }

  const options = () => ({ worktreePath: dir, prompt: 'say pong', turnLimit: 3, timeoutMs: 5000 });

  it('streams parsed events and passes the flags', async () => {
    const lines = [init, assistant, toolResult, success].map((l) => `'${JSON.stringify(l)}'`).join(' ');
    const driver = new ClaudeAgentDriver(stub(`printf '%s\\n' ${lines}`));

    const events = await collect(driver.run(options()));

    expect(events.map((e) => e.type)).toEqual(['assistant', 'tool_use', 'tool_result', 'result']);
    expect(readFileSync(join(dir, 'args'), 'utf-8').split('\n').slice(1, -1)).toEqual([
      '-p', 'say pong', '--output-format', 'stream-json', '--verbose', '--max-turns', '3',
    ]);
  });

  it('resumes the session in the worktree', async () => {
    const driver = new ClaudeAgentDriver(stub(`printf '%s\\n' '${JSON.stringify(success)}'`));

    await collect(driver.resume('s-1', options()));

    const [cwd, ...args] = readFileSync(join(dir, 'args'), 'utf-8').split('\n');
    expect(cwd).toContain('claude-driver-');
    expect(args.slice(0, 4)).toEqual(['-p', 'say pong', '--resume', 's-1']);
  });

  it('kills the process and throws AgentTimeoutError on the time limit', async () => {
    const driver = new ClaudeAgentDriver(stub(`printf '%s\\n' '${JSON.stringify(assistant)}'\nexec sleep 10`));

    const events: RunEvent[] = [];
    await expect(async () => {
      for await (const event of driver.run({ ...options(), timeoutMs: 1000 })) events.push(event);
    }).rejects.toThrow(AgentTimeoutError);
    expect(events).toHaveLength(2);
  });

  it('throws with stderr when claude exits without a result', async () => {
    const driver = new ClaudeAgentDriver(stub(`echo 'Invalid API key' >&2\nexit 1`));

    await expect(collect(driver.run(options()))).rejects.toThrow('claude exited with code 1: Invalid API key');
  });

  it('keeps the events of a failed result that exits non-zero', async () => {
    const failed = { type: 'result', subtype: 'error_max_turns', is_error: true, session_id: 's-2' };
    const driver = new ClaudeAgentDriver(stub(`printf '%s\\n' '${JSON.stringify(failed)}'\nexit 1`));

    expect((await collect(driver.run(options()))).map((e) => e.type)).toEqual(['error', 'result']);
  });

  it('throws when the binary is missing', async () => {
    const driver = new ClaudeAgentDriver(join(dir, 'missing'));

    await expect(collect(driver.run(options()))).rejects.toThrow('ENOENT');
  });

  it('refuses to start without CLAUDE_CODE_OAUTH_TOKEN', async () => {
    delete process.env.CLAUDE_CODE_OAUTH_TOKEN;
    const driver = new ClaudeAgentDriver(stub('exit 0'));

    await expect(collect(driver.run(options()))).rejects.toThrow('CLAUDE_CODE_OAUTH_TOKEN is not set');
  });
});
