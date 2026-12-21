# Task ID: 25

**Title:** Serve web client from API

**Status:** done

**Dependencies:** 18 ✓, 23 ✓

**Priority:** medium

**Description:** Configure the Fastify API to serve the built web client static files, making the app accessible from a single endpoint.

**Details:**

1. Install @fastify/static in engine package
2. After pnpm build, web client outputs to packages/web/dist
3. Serve static files from /
4. API routes take precedence at /api/*
5. SPA fallback: serve index.html for non-API routes
6. Add build:web script to root package.json

```typescript
// packages/engine/src/api/server.ts
import fastifyStatic from '@fastify/static';
import path from 'path';

export async function createServer(deps: Dependencies) {
  const app = Fastify({ logger: true });
  
  // API routes first
  app.register(projectRoutes(deps), { prefix: '/api/projects' });
  // ... other API routes
  
  // Static files
  await app.register(fastifyStatic, {
    root: path.join(__dirname, '../../web/dist'),
    prefix: '/',
  });
  
  // SPA fallback
  app.setNotFoundHandler((req, reply) => {
    if (!req.url.startsWith('/api')) {
      return reply.sendFile('index.html');
    }
    reply.code(404).send({ error: 'Not found' });
  });
  
  return app;
}
```

**Test Strategy:**

Build both packages, start server, verify: index.html served at /, static assets load correctly, /api/* routes work, unknown routes serve SPA.
