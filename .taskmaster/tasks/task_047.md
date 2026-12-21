# Task ID: 47

**Title:** Worker configuration from the environment

**Status:** pending

**Dependencies:** None

**Priority:** high

**Description:** Read WORKTREE_DIR, AGENT_TURN_LIMIT, AGENT_TIMEOUT_MINUTES, VERIFY_MAX_ATTEMPTS, PR_POLL_SECONDS with defaults.

**Details:**

Add worker/config.ts exporting loadWorkerConfig(env). Defaults from the PRD table; ~ expands to the home directory; invalid numbers throw with the variable name. Document the variables in docs/plan.md. See .taskmaster/docs/prd-4c.md.

**Test Strategy:**

Unit tests for defaults, overrides, ~ expansion and an invalid number.
