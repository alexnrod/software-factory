import { describe, expect, it } from 'vitest';
import { taskStatus, type TaskStatus } from '../db/schema.js';
import {
  canTransition,
  getValidTransitions,
  InvalidTransitionError,
  transition,
} from './task-state-machine.js';

const VALID: [TaskStatus, TaskStatus][] = [
  ['backlog', 'planning'],
  ['planning', 'awaiting_approval'],
  ['planning', 'failed'],
  ['awaiting_approval', 'implementing'],
  ['awaiting_approval', 'backlog'],
  ['implementing', 'verifying'],
  ['implementing', 'failed'],
  ['verifying', 'reviewing'],
  ['verifying', 'implementing'],
  ['verifying', 'failed'],
  ['reviewing', 'review'],
  ['reviewing', 'implementing'],
  ['reviewing', 'failed'],
  ['review', 'done'],
  ['review', 'rejected'],
  ['review', 'implementing'],
  ['failed', 'backlog'],
];

const states = taskStatus.enumValues;
const isValid = (from: TaskStatus, to: TaskStatus) =>
  VALID.some(([f, t]) => f === from && t === to);
const INVALID = states.flatMap((from) =>
  states.filter((to) => !isValid(from, to)).map((to): [TaskStatus, TaskStatus] => [from, to]),
);

describe('task state machine', () => {
  it.each(VALID)('allows %s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(true);
    expect(transition(from, to)).toBe(to);
  });

  it('rejects all 83 other pairs, including self-transitions', () => {
    expect(INVALID).toHaveLength(states.length ** 2 - VALID.length);
    for (const [from, to] of INVALID) {
      expect(canTransition(from, to)).toBe(false);
      expect(() => transition(from, to)).toThrow(InvalidTransitionError);
    }
  });

  it('names both states in the error', () => {
    const error = (() => {
      try {
        transition('verifying', 'review');
      } catch (e) {
        return e;
      }
    })();
    expect(error).toBeInstanceOf(InvalidTransitionError);
    expect(error).toMatchObject({
      current: 'verifying',
      next: 'review',
      message: "Invalid transition from 'verifying' to 'review'",
    });
  });

  it('rejects states outside the enum', () => {
    const bogus = 'archived' as TaskStatus;
    expect(canTransition(bogus, 'backlog')).toBe(false);
    expect(canTransition('backlog', bogus)).toBe(false);
    expect(() => transition(bogus, 'backlog')).toThrow(InvalidTransitionError);
  });

  it('lists valid transitions per state as a copy', () => {
    for (const from of states) {
      expect(getValidTransitions(from).sort()).toEqual(
        VALID.filter(([f]) => f === from).map(([, t]) => t).sort(),
      );
    }
    getValidTransitions('backlog').push('done');
    expect(getValidTransitions('backlog')).toEqual(['planning']);
  });
});
