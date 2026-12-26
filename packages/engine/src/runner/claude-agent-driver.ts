import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { AgentTimeoutError, type AgentDriver, type RunEvent, type RunOptions } from './agent-driver.js';

interface ContentBlock {
  type: string;
  text?: string;
  name?: string;
  input?: unknown;
  content?: string | { type: string; text?: string }[];
}

/** One line of `claude -p --output-format stream-json --verbose`, reduced to the fields the factory reads. */
interface StreamLine {
  type: string;
  subtype?: string;
  is_error?: boolean;
  result?: string;
  session_id?: string;
  total_cost_usd?: number;
  usage?: Record<string, unknown>;
  message?: { content?: string | ContentBlock[] };
}

const TOKEN_FIELDS = ['input_tokens', 'output_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens'];

export function parseStreamLine(line: string): RunEvent[] {
  const msg = JSON.parse(line) as StreamLine;
  const blocks = Array.isArray(msg.message?.content) ? msg.message.content : [];
  switch (msg.type) {
    case 'assistant':
      return blocks.flatMap((b): RunEvent[] => {
        if (b.type === 'text' && b.text) return [{ type: 'assistant', message: b.text }];
        if (b.type === 'tool_use') return [{ type: 'tool_use', tool: b.name ?? '', input: b.input }];
        return [];
      });
    case 'user':
      return blocks
        .filter((b) => b.type === 'tool_result')
        .map((b) => ({
          type: 'tool_result',
          output: typeof b.content === 'string' ? b.content : (b.content ?? []).map((part) => part.text ?? '').join('\n'),
        }));
    case 'result': {
      const tokens = TOKEN_FIELDS.reduce((sum, field) => {
        const value = msg.usage?.[field];
        return sum + (typeof value === 'number' ? value : 0);
      }, 0);
      const result: RunEvent = { type: 'result', cost: msg.total_cost_usd ?? 0, tokens, sessionId: msg.session_id ?? '' };
      const failed = msg.is_error === true || msg.subtype !== 'success';
      return failed ? [{ type: 'error', message: msg.result ?? msg.subtype ?? 'claude reported an error' }, result] : [result];
    }
    default:
      // system init and other lines carry nothing the factory stores
      return [];
  }
}

/** Runs Claude Code headless in the worktree; login comes from CLAUDE_CODE_OAUTH_TOKEN (`claude setup-token`). */
export class ClaudeAgentDriver implements AgentDriver {
  constructor(private readonly command = 'claude') {}

  run(options: RunOptions): AsyncGenerator<RunEvent> {
    return this.stream(['-p', options.prompt], options);
  }

  resume(sessionId: string, options: RunOptions): AsyncGenerator<RunEvent> {
    return this.stream(['-p', options.prompt, '--resume', sessionId], options);
  }

  private async *stream(args: string[], { worktreePath, turnLimit, timeoutMs, readDirs = [] }: RunOptions): AsyncGenerator<RunEvent> {
    if (!process.env.CLAUDE_CODE_OAUTH_TOKEN) {
      throw new Error('CLAUDE_CODE_OAUTH_TOKEN is not set; create one with `claude setup-token`');
    }
    const deadline = new AbortController();
    // shortcut: the abort kills only claude, not the commands its tools started; use a process group if orphans show up.
    const timer = setTimeout(() => {
      deadline.abort();
    }, timeoutMs);
    const proc = spawn(
      this.command,
      [...args, ...readDirs.flatMap((dir) => ['--add-dir', dir]), '--output-format', 'stream-json', '--verbose', '--max-turns', String(turnLimit)],
      { cwd: worktreePath, stdio: ['ignore', 'pipe', 'pipe'], signal: deadline.signal },
    );
    let stderr = '';
    proc.stderr.setEncoding('utf-8').on('data', (chunk: string) => {
      stderr = (stderr + chunk).slice(-4000);
    });
    // resolves instead of rejecting, so a spawn error is not unhandled while the stream is read
    const closed = new Promise<number | Error | null>((resolve) => {
      proc.on('close', resolve);
      proc.on('error', resolve);
    });

    try {
      let sawResult = false;
      for await (const line of createInterface({ input: proc.stdout })) {
        if (!line.trim()) continue;
        for (const event of parseStreamLine(line)) {
          if (event.type === 'result') sawResult = true;
          yield event;
        }
      }
      const code = await closed;
      if (deadline.signal.aborted) throw new AgentTimeoutError(timeoutMs);
      if (code instanceof Error) throw code;
      if (!sawResult && code !== 0) {
        throw new Error(`claude exited with code ${String(code)}: ${stderr.trim() || 'no output'}`);
      }
    } finally {
      clearTimeout(timer);
      // the consumer stopped early or the stream failed: do not leave claude running
      if (proc.exitCode === null && proc.signalCode === null) proc.kill();
    }
  }
}
