# Task ID: 30

**Title:** Add epics API endpoints

**Status:** done

**Dependencies:** 29 ✓

**Priority:** high

**Description:** Extend the REST API with endpoints for epics: list, create, describe (with tasks and aggregates), update. Task create and update endpoints accept optional `epicId`. Derived aggregates per epic: task counts per board group, total cost, tokens, runs.

**Details:**

1. Add to `packages/engine/src/api/server.ts`:

```typescript
const epicBody = {
  type: 'object',
  required: ['title'],
  additionalProperties: false,
  properties: {
    title: text,
    description: { type: 'string' },
  },
} as const;

app.get('/api/epics', () => epics.list());

app.post<{ Body: { title: string; description?: string } }>(
  '/api/epics',
  { schema: { body: epicBody } },
  async (req, reply) => reply.code(201).send(await epics.create(req.body))
);

app.get<Id>('/api/epics/:id', { schema: { params: idParams } }, async (req) => {
  const epic = await epics.describe(req.params.id);
  if (!epic) throw notFound('Epic', req.params.id);
  return epic; // includes tasks, aggregates
});

app.patch<Id & { Body: { title?: string; description?: string } }>(
  '/api/epics/:id',
  { schema: { params: idParams, body: { type: 'object', properties: { title: text, description: { type: 'string' } } } } },
  async (req) => {
    const epic = await epics.update(req.params.id, req.body);
    if (!epic) throw notFound('Epic', req.params.id);
    return epic;
  }
);
```

2. Update taskBody to include `epicId: { type: 'integer', minimum: 1, maximum: 2147483647, nullable: true }`

3. Epic describe response includes:
- tasks: Task[]
- taskCounts: { backlog, planning, awaiting_approval, implementing, verifying, reviewing, review, done, failed, rejected }
- aggregates: { totalCost, totalTokens, totalRuns, totalDurationSec }

4. Calculate aggregates by joining runs table and summing cost/tokens/duration.

**Test Strategy:**

API tests in server.test.ts: create epic, list epics, describe epic returns tasks and aggregates, update epic, create task with epicId, 404 on unknown epic, validation errors for invalid input.
