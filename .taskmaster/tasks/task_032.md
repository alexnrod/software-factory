# Task ID: 32

**Title:** Add start endpoint to begin planning

**Status:** done

**Dependencies:** None

**Priority:** high

**Description:** Add `POST /api/tasks/:id/start` endpoint that moves a backlog task to `planning` status and enqueues the planning job. Only valid for tasks in `backlog` status.

**Details:**

1. Add to `packages/engine/src/api/server.ts`:

```typescript
app.post<Id>('/api/tasks/:id/start', { schema: { params: idParams } }, async (req) => {
  if (!(await tasks.findById(req.params.id))) throw notFound('Task', req.params.id);
  const task = await tasks.updateStatus(req.params.id, 'planning', 'backlog').catch((error: unknown) => {
    throw new HttpError(409, error instanceof Error ? error.message : String(error));
  });
  // Enqueue planning job via pg-boss
  await queue.send('planning', { taskId: req.params.id });
  return task;
});
```

2. The state machine already allows `backlog -> planning` transition.

3. If a queue instance is not available in the server context, the endpoint still transitions the status (the job worker will pick it up on next poll or the planning can be triggered separately).

4. Consider adding a `startedAt` timestamp to tasks if not present.

**Test Strategy:**

API tests: start moves backlog task to planning, start returns 409 for non-backlog task, start returns 404 for unknown task. Integration test: start enqueues planning job (mock or test queue).
