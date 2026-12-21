# Task ID: 54

**Title:** End-to-end worker integration test

**Status:** pending

**Dependencies:** 46, 48, 49, 50, 51, 52

**Priority:** high

**Description:** Drive one task from start through approve to review with the fakes through the real queue and worker composition.

**Details:**

Uses factory_test, real pg-boss queue, createWorker with FakeAgentDriver and the fake git host. POST start, wait for awaiting_approval, POST approve, wait for review. See .taskmaster/docs/prd-4c.md.

**Test Strategy:**

The test itself; the full gate passes.
