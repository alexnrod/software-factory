# Task ID: 52

**Title:** Worker entry point and graceful shutdown

**Status:** pending

**Dependencies:** 48, 49, 50, 51

**Priority:** high

**Description:** packages/engine/src/worker/index.ts with real driver and git host, npm script worker.

**Details:**

Loads the repo root .env like api/index.ts. Exits 1 with one log line if CLAUDE_CODE_OAUTH_TOKEN is missing. Recovers stale runs, starts heartbeat, processRuns, PR polling. SIGTERM and SIGINT: stop taking jobs, finish the running job, close queue and db. Add the engine script "worker": "node dist/worker/index.js". See .taskmaster/docs/prd-4c.md.

**Test Strategy:**

npm run build produces dist/worker/index.js. Unit test for the token check if it is a separate function.
