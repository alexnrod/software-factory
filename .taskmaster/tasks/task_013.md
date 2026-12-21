# Task ID: 13

**Title:** Implement verify loop with retry logic

**Status:** done

**Dependencies:** 12 ✓

**Priority:** high

**Description:** After implementation run, execute project check commands in worktree. On failure, resume agent session with error output, retry up to 3 times, then fail the task.

**Details:**

1. Create packages/engine/src/runner/verify-loop.ts
2. After implementation run completes, execute each check command in worktree
3. On check failure, call agent.resume() with the check output as prompt
4. Track attempt count on task
5. After 3 failed attempts, transition task to 'failed'
6. On success, transition task to 'review'

```typescript
// packages/engine/src/runner/verify-loop.ts
export class VerifyLoop {
  constructor(
    private agent: AgentDriver,
    private tasks: TaskRepository,
    private runs: RunRepository,
    private maxAttempts = 3,
  ) {}

  async verify(task: Task, project: Project, worktreePath: string, sessionId: string): Promise<boolean> {
    for (let attempt = 1; attempt <= this.maxAttempts; attempt++) {
      const checkResult = await this.runChecks(project.checkCommands, worktreePath);
      
      if (checkResult.success) {
        await this.tasks.updateStatus(task.id, 'review');
        return true;
      }
      
      if (attempt < this.maxAttempts) {
        const run = await this.runs.create({ taskId: task.id, stage: 'verifying' });
        await this.resumeAgent(sessionId, checkResult.output, run.id);
      }
    }
    
    await this.tasks.updateStatus(task.id, 'failed');
    return false;
  }
}
```

**Test Strategy:**

Tests with FakeAgentDriver: check passes on first try → task to review, check fails then passes on retry → task to review, check fails 3 times → task to failed. All runs stored in DB.
