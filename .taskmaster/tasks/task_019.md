# Task ID: 19

**Title:** Implement Server-Sent Events with LISTEN/NOTIFY

**Status:** done

**Dependencies:** 18 ✓

**Priority:** medium

**Description:** Add SSE endpoint fed by Postgres LISTEN/NOTIFY for real-time updates on task and run changes.

**Details:**

1. Create Postgres triggers that NOTIFY on task/run changes
2. Add migration for triggers on tasks and runs tables
3. Create packages/engine/src/api/sse.ts for SSE handling
4. Use pg LISTEN to receive notifications
5. Broadcast to connected SSE clients
6. SSE endpoint: GET /api/events

```sql
-- migration: add notify triggers
CREATE OR REPLACE FUNCTION notify_task_change() RETURNS TRIGGER AS $$
BEGIN
  PERFORM pg_notify('task_changes', json_build_object(
    'id', NEW.id,
    'status', NEW.status,
    'operation', TG_OP
  )::text);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER task_change_trigger
AFTER INSERT OR UPDATE ON tasks
FOR EACH ROW EXECUTE FUNCTION notify_task_change();
```

```typescript
// packages/engine/src/api/sse.ts
export function setupSSE(app: FastifyInstance, db: Pool) {
  const clients = new Set<ServerResponse>();
  
  db.query('LISTEN task_changes');
  db.query('LISTEN run_changes');
  
  db.on('notification', (msg) => {
    for (const client of clients) {
      client.write(`data: ${msg.payload}\n\n`);
    }
  });
  
  app.get('/api/events', (req, reply) => {
    reply.raw.writeHead(200, { 'Content-Type': 'text/event-stream' });
    clients.add(reply.raw);
    req.raw.on('close', () => clients.delete(reply.raw));
  });
}
```

**Test Strategy:**

Integration test: connect to SSE endpoint, update task via API in parallel, verify SSE receives notification with correct payload. Test client disconnect cleanup.
