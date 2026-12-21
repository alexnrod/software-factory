# Task ID: 18

**Title:** Create Fastify REST API

**Status:** done

**Dependencies:** 6 ✓

**Priority:** medium

**Description:** Create REST API on Fastify for projects, tasks, runs, run_events, and approvals. Bind to 127.0.0.1 with configurable host/port.

**Details:**

1. Install fastify, @fastify/cors in engine package
2. Create packages/engine/src/api/server.ts with Fastify instance
3. Create route modules for each resource
4. GET/POST for projects, tasks, approvals
5. GET for runs and run_events (read-only)
6. POST /tasks/:id/approve and /tasks/:id/reject
7. Bind to HOST and PORT from environment, default 127.0.0.1:3000

```typescript
// packages/engine/src/api/server.ts
import Fastify from 'fastify';
import cors from '@fastify/cors';

export async function createServer(deps: Dependencies) {
  const app = Fastify({ logger: true });
  await app.register(cors, { origin: true });
  
  app.register(projectRoutes(deps), { prefix: '/api/projects' });
  app.register(taskRoutes(deps), { prefix: '/api/tasks' });
  app.register(runRoutes(deps), { prefix: '/api/runs' });
  
  return app;
}

// packages/engine/src/api/routes/tasks.ts
export function taskRoutes(deps: Dependencies): FastifyPluginAsync {
  return async (app) => {
    app.get('/', async () => deps.tasks.findAll());
    app.get('/:id', async (req) => deps.tasks.findById(req.params.id));
    app.post('/', async (req) => deps.tasks.create(req.body));
    app.post('/:id/approve', async (req) => { /* create approval, transition */ });
    app.post('/:id/reject', async (req) => { /* create rejection with comment */ });
  };
}
```

**Test Strategy:**

API tests with supertest against factory_test: all CRUD endpoints return correct data, approve/reject endpoints create records and transition state, invalid requests return appropriate errors.
