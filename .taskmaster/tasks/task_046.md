# Task ID: 46

**Title:** Approve enqueues the implementing job

**Status:** pending

**Dependencies:** None

**Priority:** high

**Description:** POST /api/tasks/:id/approve enqueues an implementing run after the status change.

**Details:**

In api/server.ts, after approvals.decide with decision approve, call queue?.enqueueRun(task.id, 'implementing'), same shortcut note as /start. Reject enqueues nothing. See .taskmaster/docs/prd-4c.md.

**Test Strategy:**

API test with a fake queue: approve enqueues one implementing job, reject enqueues none.
