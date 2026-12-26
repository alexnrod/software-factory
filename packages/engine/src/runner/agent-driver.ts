export interface RunOptions {
  worktreePath: string;
  prompt: string;
  turnLimit: number;
  timeoutMs: number;
  /** Folders outside the worktree the agent may read, e.g. attachments. */
  readDirs?: string[];
}

// Simplified view of Claude Code's `--output-format stream-json` lines; the real driver maps them.
export type RunEvent =
  | { type: 'assistant'; message: string }
  | { type: 'tool_use'; tool: string; input: unknown }
  | { type: 'tool_result'; output: string }
  | { type: 'result'; cost: number; tokens: number; sessionId: string }
  | { type: 'error'; message: string };

export interface AgentDriver {
  run(options: RunOptions): AsyncGenerator<RunEvent>;
  // `claude --resume` must run in the same worktree, under its own limits; options.prompt is the follow-up.
  resume(sessionId: string, options: RunOptions): AsyncGenerator<RunEvent>;
}

export class AgentTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`agent run exceeded ${String(timeoutMs)} ms`);
    this.name = 'AgentTimeoutError';
  }
}
