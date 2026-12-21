# Task ID: 50

**Title:** Stale run recovery on startup

**Status:** pending

**Dependencies:** 48

**Priority:** high

**Description:** Mark running runs with heartbeat older than 5 minutes as failed (worker restarted) and fail their tasks.

**Details:**

Repository function in run-repository.ts, called once by the worker before processRuns. See .taskmaster/docs/prd-4c.md.

**Test Strategy:**

Test against factory_test: a stale run and its task become failed; a fresh running run is untouched.
