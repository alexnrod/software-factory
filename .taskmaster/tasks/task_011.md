# Task ID: 11

**Title:** Implement real agent driver

**Status:** done

**Dependencies:** 10 ✓

**Priority:** medium

**Description:** Implement the real agent driver that spawns 'claude -p <prompt> --output-format stream-json --verbose' and parses the stream into RunEvents.

**Details:**

1. Create packages/engine/src/runner/claude-agent-driver.ts
2. Use child_process.spawn with CLAUDE_CODE_OAUTH_TOKEN in environment
3. Parse newline-delimited JSON from stdout
4. Handle stderr for error messages
5. Implement timeout using AbortController
6. Support --resume flag for continuing sessions
7. Extract cost and tokens from final result event

```typescript
// packages/engine/src/runner/claude-agent-driver.ts
export class ClaudeAgentDriver implements AgentDriver {
  async *run(options: RunOptions): AsyncGenerator<RunEvent> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), options.timeoutMs);
    
    const proc = spawn('claude', [
      '-p', options.prompt,
      '--output-format', 'stream-json',
      '--verbose',
      '--max-turns', String(options.turnLimit),
    ], {
      cwd: options.worktreePath,
      env: { ...process.env, CLAUDE_CODE_OAUTH_TOKEN: process.env.CLAUDE_CODE_OAUTH_TOKEN },
      signal: controller.signal,
    });
    
    for await (const line of readline.createInterface({ input: proc.stdout })) {
      yield this.parseEvent(JSON.parse(line));
    }
    
    clearTimeout(timeout);
  }
}
```

**Test Strategy:**

This is the real implementation - no automated tests run it. Manual smoke test script spawns claude with a trivial prompt in a temp directory, verifies events are parsed correctly.
