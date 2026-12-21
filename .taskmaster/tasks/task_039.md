# Task ID: 39

**Title:** Build Task detail view

**Status:** done

**Dependencies:** 33 ✓, 34 ✓, 35 ✓, 36 ✓

**Priority:** high

**Description:** Implement comprehensive task detail: header (ID, project, epic, state, priority, attempt, times), stage bar (Plan/Approve/Build/Verify/Review/Merge), description, plan with readiness box, approvals list, runs list with expandable live event log, review rounds, cost/tokens, decision bar for awaiting_approval tasks, Retry button for failed, Start button for backlog, Open PR for tasks with PR.

**Details:**

1. Create `packages/web/src/components/TaskDetail.tsx` matching the design:

```typescript
export function TaskDetail({ taskId }: { taskId: number }) {
  const { task, runs, reviewRounds, approvals } = useTaskDetail(taskId);
  
  return (
    <>
      <header className="d-head">
        <TaskDetailHeader task={task} />
        <StageLine task={task} /> {/* 6 stations: Plan, Approve, Build, Verify, Review, Merge */}
      </header>
      
      {task.status === 'failed' && <FailureCallout task={task} run={runs[runs.length - 1]} />}
      {task.status === 'review' && <MergeCallout task={task} />}
      
      <div className="d-cols">
        <div>
          <DescriptionSection description={task.description} />
          <PlanSection plan={task.plan} readiness={{ status: task.readinessStatus, reasons: task.readinessReasons }} />
          <ApprovalsSection approvals={approvals} />
          <ReviewRoundsSection rounds={reviewRounds} />
        </div>
        <div>
          <RunsSection runs={runs} taskId={taskId} />
          <AggregatesSection aggregates={task.aggregates} />
        </div>
      </div>
      
      {task.status === 'awaiting_approval' && <DecisionBar taskId={taskId} />}
    </>
  );
}
```

2. DecisionBar: comment textarea (auto-resize), Reject button (requires comment), Approve button.

3. RunsSection: timeline with expandable runs, each showing live event log via SSE.

4. Stage bar shows current station highlighted, completed ones filled.

5. Action buttons based on state: Start (backlog), Retry (failed), Open PR (has prUrl).

**Test Strategy:**

Component tests per section: stage bar shows correct station for each state, readiness box colors match status, runs expand/collapse, live log updates via SSE, decision bar validates comment on reject, approve/reject call correct API endpoints.
