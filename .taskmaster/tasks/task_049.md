# Task ID: 49

**Title:** PR watcher polling between jobs

**Status:** pending

**Dependencies:** 48

**Priority:** high

**Description:** Run checkPRs every PR_POLL_SECONDS, never while a job runs.

**Details:**

In the worker, a timer calls checkPRs only when no job is in progress; a job does not start while checkPRs runs (one mutex). See .taskmaster/docs/prd-4c.md.

**Test Strategy:**

Test with fake timers: a poll during a job is skipped; a job waits for a running poll.
