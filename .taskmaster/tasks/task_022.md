# Task ID: 22

**Title:** Build task detail component

**Status:** done

**Dependencies:** 21 ✓

**Priority:** medium

**Description:** Create task detail view showing description, plan, approvals, runs with live event log, PR link, and cost breakdown.

**Details:**

1. Create packages/web/src/components/TaskDetail.tsx
2. Fetch task, runs, and run_events from API
3. Display task description and plan (markdown rendered)
4. List approvals with decision and comment
5. For each run: stage, status, cost, tokens
6. Live event log: subscribe to SSE filtered by run
7. Show PR link when in review state
8. Mobile-optimized layout

```typescript
// packages/web/src/components/TaskDetail.tsx
export function TaskDetail({ taskId }: { taskId: number }) {
  const [task, setTask] = useState<Task>();
  const [runs, setRuns] = useState<Run[]>([]);
  const [events, setEvents] = useState<RunEvent[]>([]);
  
  // Fetch data and subscribe to SSE
  
  return (
    <div className="task-detail">
      <h1>{task?.title}</h1>
      <StatusBadge status={task?.status} />
      
      <section>
        <h2>Description</h2>
        <Markdown>{task?.description}</Markdown>
      </section>
      
      {task?.plan && (
        <section>
          <h2>Plan</h2>
          <Markdown>{task.plan}</Markdown>
        </section>
      )}
      
      <section>
        <h2>Runs</h2>
        {runs.map(run => <RunCard key={run.id} run={run} events={events.filter(e => e.runId === run.id)} />)}
      </section>
      
      {task?.prUrl && <a href={task.prUrl}>View Pull Request</a>}
    </div>
  );
}
```

**Test Strategy:**

Component tests: renders task details correctly, displays plan when present, shows run events in order, live updates when SSE event received.
