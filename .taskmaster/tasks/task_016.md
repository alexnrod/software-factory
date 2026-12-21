# Task ID: 16

**Title:** Implement planning stage

**Status:** done

**Dependencies:** 12 ✓

**Priority:** high

**Description:** Before implementation, run a planning agent session that produces a plan and readiness assessment stored on the task. Task moves to awaiting_approval.

**Details:**

1. Create packages/engine/src/runner/planning-stage.ts
2. Planning prompt asks agent to: analyze codebase, propose implementation plan, assess readiness
3. Parse agent output for plan and readiness fields
4. Store plan and readiness_assessment on task record
5. Transition task from 'planning' to 'awaiting_approval'
6. No implementation run can start without an approval record

```typescript
// packages/engine/src/runner/planning-stage.ts
const PLANNING_PROMPT = `
Analyze the following task and the current codebase.

Task: {title}
Description: {description}

Provide:
1. A step-by-step implementation plan
2. Files that will be created or modified
3. Potential risks or blockers
4. Readiness assessment: Ready / Needs clarification / Blocked

Output as JSON: { plan: string, readiness: 'ready' | 'needs_clarification' | 'blocked', notes: string }
`;

export class PlanningStage {
  async plan(task: Task, project: Project): Promise<void> {
    const run = await this.runner.execute(task, project, 'planning');
    const output = this.parseOutput(run);
    
    await this.tasks.update(task.id, {
      plan: output.plan,
      readinessAssessment: output.readiness,
    });
    await this.tasks.updateStatus(task.id, 'awaiting_approval');
  }
}
```

**Test Strategy:**

Tests with FakeAgentDriver configured to return plan output: task receives plan and assessment, transitions to awaiting_approval, attempting to start implementation without approval throws error.
