import {
  doublePrecision,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
  unique,
} from 'drizzle-orm/pg-core';

export const taskStatus = pgEnum('task_status', [
  'backlog',
  'planning',
  'awaiting_approval',
  'implementing',
  'verifying',
  'reviewing',
  'review',
  'done',
  'failed',
  'rejected',
]);
export type TaskStatus = (typeof taskStatus.enumValues)[number];

export const taskPriority = pgEnum('task_priority', ['high', 'medium', 'low']);
export const runStage = pgEnum('run_stage', ['planning', 'implementing', 'verifying', 'reviewing']);
export const runStatus = pgEnum('run_status', ['running', 'succeeded', 'failed']);
export const approvalDecision = pgEnum('approval_decision', ['approve', 'reject']);

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

export const projects = pgTable('projects', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  clonePath: text('clone_path').notNull(),
  githubRepo: text('github_repo').notNull(),
  defaultBranch: text('default_branch').notNull().default('main'),
  checkCommands: jsonb('check_commands').$type<string[]>().notNull().default([]),
});

export const tasks = pgTable('tasks', {
  id: serial('id').primaryKey(),
  projectId: integer('project_id').notNull().references(() => projects.id),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  priority: taskPriority('priority').notNull().default('medium'),
  status: taskStatus('status').notNull().default('backlog'),
  attemptCount: integer('attempt_count').notNull().default(0),
  plan: text('plan'),
  readinessAssessment: text('readiness_assessment'),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const runs = pgTable('runs', {
  id: serial('id').primaryKey(),
  taskId: integer('task_id').notNull().references(() => tasks.id),
  stage: runStage('stage').notNull(),
  status: runStatus('status').notNull().default('running'),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
  heartbeatAt: timestamp('heartbeat_at', { withTimezone: true }), // set while a worker holds the run; the watchdog fails stale runs
  finishedAt: timestamp('finished_at', { withTimezone: true }),
  cost: doublePrecision('cost'), // USD, from the result event
  tokens: integer('tokens'),
  exitReason: text('exit_reason'),
  checkName: text('check_name'), // the PR check a watcher fix run tried to fix; each check gets one attempt
});

export const runEvents = pgTable(
  'run_events',
  {
    id: serial('id').primaryKey(),
    runId: integer('run_id').notNull().references(() => runs.id),
    sequence: integer('sequence').notNull(),
    eventType: text('event_type').notNull(),
    payload: jsonb('payload').notNull(),
    timestamp: timestamp('timestamp', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.runId, t.sequence)],
);

export const approvals = pgTable('approvals', {
  id: serial('id').primaryKey(),
  taskId: integer('task_id').notNull().references(() => tasks.id),
  decision: approvalDecision('decision').notNull(),
  comment: text('comment'),
  createdAt: createdAt(),
});
