# Task ID: 35

**Title:** Add aggregates to task describe endpoint

**Status:** done

**Dependencies:** None

**Priority:** medium

**Description:** Extend `GET /api/tasks/:id` to return derived aggregates: total cost (sum of run costs), total tokens, number of runs, and agent time (sum of run durations in seconds).

**Details:**

1. Update task describe in server.ts or task-repository:

```typescript
app.get<Id>('/api/tasks/:id', { schema: { params: idParams } }, async (req) => {
  const task = await tasks.findById(req.params.id);
  if (!task) throw notFound('Task', req.params.id);
  
  const taskRuns = await runs.listByTask(req.params.id);
  const aggregates = {
    totalCost: taskRuns.reduce((sum, r) => sum + (r.cost ?? 0), 0),
    totalTokens: taskRuns.reduce((sum, r) => sum + (r.tokens ?? 0), 0),
    runCount: taskRuns.length,
    agentTimeSec: taskRuns.reduce((sum, r) => {
      if (!r.startedAt) return sum;
      const end = r.finishedAt ?? new Date();
      return sum + (end.getTime() - r.startedAt.getTime()) / 1000;
    }, 0)
  };
  
  return { ...task, aggregates };
});
```

2. Consider caching aggregates or computing in SQL for performance:
```sql
SELECT 
  COALESCE(SUM(cost), 0) as total_cost,
  COALESCE(SUM(tokens), 0) as total_tokens,
  COUNT(*) as run_count,
  COALESCE(SUM(EXTRACT(EPOCH FROM (COALESCE(finished_at, NOW()) - started_at))), 0) as agent_time_sec
FROM runs WHERE task_id = $1
```

**Test Strategy:**

API tests: task with no runs returns zeros, task with multiple runs returns correct sums, running tasks include elapsed time in agentTimeSec, cost/tokens are rounded appropriately.
