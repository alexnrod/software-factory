# Task ID: 51

**Title:** Worker heartbeat and GET /api/health

**Status:** pending

**Dependencies:** 48

**Priority:** high

**Description:** worker_heartbeat one-row table, worker writes it every 30 seconds, API exposes it, UI shows Worker offline.

**Details:**

Drizzle migration for worker_heartbeat (id fixed 1, heartbeat_at). GET /api/health returns {api:'ok', worker:{lastHeartbeatAt}}. Web header shows 'Worker offline' when older than 2 minutes or missing, styled per docs/design/ui.html warning tokens. See .taskmaster/docs/prd-4c.md.

**Test Strategy:**

Repository and API tests; web test for the offline badge.
