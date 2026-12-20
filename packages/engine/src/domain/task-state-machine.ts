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

const TRANSITIONS: Record<TaskStatus, readonly TaskStatus[]> = {
  backlog: ['planning'],
  planning: ['awaiting_approval', 'failed'],
  // Only an approval reaches implementing; a rejection goes back to backlog.
  awaiting_approval: ['implementing', 'backlog'],
  implementing: ['verifying', 'failed'],
  verifying: ['reviewing', 'implementing', 'failed'],
  reviewing: ['review', 'implementing', 'failed'],
  review: ['done', 'rejected', 'implementing'],
  done: [],
  failed: ['backlog'],
  rejected: [],
};

export function canTransition(current: TaskStatus, next: TaskStatus): boolean {
  // hasOwn guards against values from outside the type system, e.g. a bad API payload.
  return Object.hasOwn(TRANSITIONS, current) && TRANSITIONS[current].includes(next);
}

export function transition(current: TaskStatus, next: TaskStatus): TaskStatus {
  if (!canTransition(current, next)) throw new InvalidTransitionError(current, next);
  return next;
}

export function getValidTransitions(current: TaskStatus): TaskStatus[] {
  return [...TRANSITIONS[current]];
}
