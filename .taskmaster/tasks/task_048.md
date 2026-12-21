# Task ID: 48

**Title:** Worker composition: dispatch jobs to stages

**Status:** pending

**Dependencies:** 47

**Priority:** high

**Description:** A createWorker(db, {agent, gitHost, config}) function that wires queue, task runner, planning stage, verify loop, PR manager and review stage.

**Details:**

worker/worker.ts. planning job -> planning stage. implementing job -> task runner, then verify loop, then PR manager, then review stage, stopping when the task leaves the expected state. A thrown stage error fails the run and the task with the error as exit reason; the worker keeps running. Log one line per job start and end: T-<id>, stage, run id, outcome, duration. See .taskmaster/docs/prd-4c.md.

**Test Strategy:**

Unit tests with FakeAgentDriver and the fake git host against factory_test: planning job ends in awaiting_approval; implementing job ends in review; a throwing stage ends in failed and the next job still runs.
