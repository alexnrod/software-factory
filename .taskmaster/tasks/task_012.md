# Task ID: 12

**Title:** Implement task runner with event storage

**Status:** done

**Dependencies:** 8 ✓, 10 ✓

**Priority:** high

**Description:** Create the task runner that orchestrates worktree creation, agent execution, and stores every event in run_events table with cost and token tracking.

**Details:**

1. Create packages/engine/src/runner/task-runner.ts
2. Accept dependencies: AgentDriver, WorktreeManager, TaskRepository, RunRepository
3. Implement run flow: create worktree → start run → execute agent → store events → update run
4. Store each event in run_events with sequence number
5. Extract and store cost/tokens from result event on run record
6. Handle agent errors and timeouts, marking run as failed
7. Update task status based on run outcome

```typescript
// packages/engine/src/runner/task-runner.ts
export class TaskRunner {
  constructor(
    private agent: AgentDriver,
    private worktrees: WorktreeManager,
    private tasks: TaskRepository,
    private runs: RunRepository,
  ) {}

  async execute(task: Task, project: Project, stage: 'planning' | 'implementing'): Promise<Run> {
    const worktreePath = await this.worktrees.create(project, task);
    const run = await this.runs.create({ taskId: task.id, stage, status: 'running' });
    
    let sequence = 0;
    try {
      for await (const event of this.agent.run({ worktreePath, prompt: task.description, ... })) {
        await this.runs.storeEvent(run.id, { sequence: sequence++, ...event });
        if (event.type === 'result') {
          await this.runs.update(run.id, { cost: event.cost, tokens: event.tokens });
        }
      }
      return await this.runs.update(run.id, { status: 'completed' });
    } catch (error) {
      return await this.runs.update(run.id, { status: 'failed', exitReason: error.message });
    }
  }
}
```

**Test Strategy:**

Integration tests with FakeAgentDriver and factory_test DB: run creates worktree, all events stored in run_events in order, cost/tokens on run record, failed runs marked correctly, timeout handled.
