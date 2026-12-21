# Task ID: 10

**Title:** Create agent driver interface and fake implementation

**Status:** done

**Dependencies:** 9 ✓

**Priority:** high

**Description:** Define the agent driver interface that spawns Claude Code and implement the fake driver that replays recorded streams from fixtures for testing.

**Details:**

1. Create packages/engine/src/runner/agent-driver.ts with interface
2. Define RunEvent types matching Claude Code stream-json output
3. Implement FakeAgentDriver that reads fixture files and emits events
4. Create fixture files with sample successful run, timeout run, error run
5. Interface must support --resume for continuing sessions

```typescript
// packages/engine/src/runner/agent-driver.ts
export interface AgentDriver {
  run(options: RunOptions): AsyncGenerator<RunEvent>;
  resume(sessionId: string, prompt: string): AsyncGenerator<RunEvent>;
}

export interface RunOptions {
  worktreePath: string;
  prompt: string;
  turnLimit: number;
  timeoutMs: number;
}

export type RunEvent = 
  | { type: 'assistant'; message: string }
  | { type: 'tool_use'; tool: string; input: unknown }
  | { type: 'tool_result'; output: string }
  | { type: 'result'; cost: number; tokens: number; sessionId: string }
  | { type: 'error'; message: string };

// packages/engine/src/runner/fake-agent-driver.ts
export class FakeAgentDriver implements AgentDriver {
  constructor(private fixturePath: string) {}
  async *run(options: RunOptions): AsyncGenerator<RunEvent> {
    const events = JSON.parse(await readFile(this.fixturePath, 'utf-8'));
    for (const event of events) {
      yield event;
    }
  }
}
```

**Test Strategy:**

Unit tests: FakeAgentDriver yields all events from fixture in order, handles empty fixture, can replay timeout scenarios. Create fixtures for: successful run with commit, failed run, timeout.
