# Task ID: 5

**Title:** Implement task state machine

**Status:** done

**Dependencies:** 4 ✓

**Priority:** high

**Description:** Create a pure TypeScript module that validates task state transitions according to the defined workflow, rejecting invalid transitions with descriptive errors.

**Details:**

1. Create packages/engine/src/domain/task-state-machine.ts
2. Define TaskStatus type matching the enum values (10 states total)
3. Define valid transitions map
4. Implement transition function that returns new state or throws on invalid transition
5. Export helper functions: canTransition, getValidTransitions

Task states (10 total): `backlog → planning → awaiting_approval → implementing → verifying → reviewing → review → done`, plus `failed` and `rejected`.

Valid transitions:
- backlog → planning
- planning → awaiting_approval, failed
- awaiting_approval → implementing (requires approval), backlog (rejected)
- implementing → verifying, failed
- verifying → reviewing (checks pass), implementing (retry), failed (after 3 attempts)
- reviewing → review (review rounds complete), implementing (fix attempt after review finding), failed
- review → done (PR merged), rejected (PR closed), implementing (fix attempt after PR check failure)
- Any state except done/rejected → failed

```typescript
import type { TaskStatus } from '../db/schema.js';

export class InvalidTransitionError extends Error {
  constructor(
    public readonly current: TaskStatus,
    public readonly next: TaskStatus,
  ) {
    super(`Invalid transition from '${current}' to '${next}'`);
    this.name = 'InvalidTransitionError';
  }
}

const TRANSITIONS: Record<TaskStatus, TaskStatus[]> = {
  backlog: ['planning'],
  planning: ['awaiting_approval', 'failed'],
  awaiting_approval: ['implementing', 'backlog'],
  implementing: ['verifying', 'failed'],
  verifying: ['reviewing', 'implementing', 'failed'],
  reviewing: ['review', 'implementing', 'failed'],
  review: ['done', 'rejected', 'implementing'],
  done: [],
  failed: ['backlog'],
  rejected: [],
};

export function transition(current: TaskStatus, next: TaskStatus): TaskStatus {
  if (!TRANSITIONS[current].includes(next)) {
    throw new InvalidTransitionError(current, next);
  }
  return next;
}

export function canTransition(current: TaskStatus, next: TaskStatus): boolean {
  return TRANSITIONS[current].includes(next);
}

export function getValidTransitions(current: TaskStatus): TaskStatus[] {
  return [...TRANSITIONS[current]];
}
```

Note: The 'reviewing' state represents the review rounds with ponytail-review (from task 27). After verification passes, the task moves to 'reviewing' where iterative code review rounds happen. Once all review rounds complete (no findings or max rounds reached), the task moves to 'review' where the PR awaits merge/close.

Workflow context:
- verifying: Check commands (typecheck, lint, test) run after implementation
- reviewing: Ponytail-review rounds with fix cycles (task 27)
- review: PR is open, awaiting merge or close by PR watcher (task 15)

**Test Strategy:**

Unit tests covering:
1. Every valid transition succeeds:
   - backlog → planning
   - planning → awaiting_approval
   - planning → failed
   - awaiting_approval → implementing
   - awaiting_approval → backlog
   - implementing → verifying
   - implementing → failed
   - verifying → reviewing
   - verifying → implementing
   - verifying → failed
   - reviewing → review
   - reviewing → implementing
   - reviewing → failed
   - review → done
   - review → rejected
   - review → implementing
   - failed → backlog
2. Every invalid transition throws InvalidTransitionError:
   - done → any state
   - rejected → any state
   - backlog → implementing (skipping stages)
   - verifying → review (skipping reviewing)
   - reviewing → done (skipping review)
3. Edge cases:
   - same state → same state throws (no self-transitions)
   - undefined states throw
4. Helper functions:
   - canTransition returns true for valid, false for invalid
   - getValidTransitions returns correct array for each state

Aim for 100% branch coverage. Run with: pnpm test --filter engine -- task-state-machine
