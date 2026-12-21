import {
  check,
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
import { sql } from 'drizzle-orm';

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
export const readinessStatus = pgEnum('readiness_status', ['ready', 'needs_info']);
export const reviewJudgment = pgEnum('review_judgment', ['real_issue', 'false_positive', 'intended']);

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

export const projects = pgTable('projects', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  clonePath: text('clone_path').notNull(),
  githubRepo: text('github_repo').notNull(),
  defaultBranch: text('default_branch').notNull().default('main'),
  checkCommands: jsonb('check_commands').$type<string[]>().notNull().default([]),
  maxReviewRounds: integer('max_review_rounds').notNull().default(3),
});

// An epic groups tasks, possibly across projects.
export const epics = pgTable('epics', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''), // Markdown
  createdAt: createdAt(),
});

export const tasks = pgTable('tasks', {
  id: serial('id').primaryKey(),
  projectId: integer('project_id').notNull().references(() => projects.id),
  epicId: integer('epic_id').references(() => epics.id),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  priority: taskPriority('priority').notNull().default('medium'),
  status: taskStatus('status').notNull().default('backlog'),
  attemptCount: integer('attempt_count').notNull().default(0),
  plan: text('plan'),
  readinessStatus: readinessStatus('readiness_status'), // set by the planning stage
  readinessReasons: jsonb('readiness_reasons').$type<string[]>().notNull().default([]),
  prUrl: text('pr_url'), // set when the review stage starts on the opened PR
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

export interface Finding {
  path: string;
  line: number;
  severity: string;
  comment: string;
}

// One reviewer run on the PR; a round without findings ends the review stage.
export const reviewRounds = pgTable('review_rounds', {
  id: serial('id').primaryKey(),
  taskId: integer('task_id').notNull().references(() => tasks.id),
  runId: integer('run_id').notNull().references(() => runs.id),
  round: integer('round').notNull(),
  reviewUrl: text('review_url'),
  findings: jsonb('findings').$type<Finding[]>().notNull(),
  createdAt: createdAt(),
});

// The fix run's judgment of one review thread; rejected ones go to the next reviewer.
export const reviewDecisions = pgTable('review_decisions', {
  id: serial('id').primaryKey(),
  taskId: integer('task_id').notNull().references(() => tasks.id),
  round: integer('round').notNull(),
  finding: text('finding').notNull(),
  judgment: reviewJudgment('judgment').notNull(),
  reason: text('reason').notNull(),
  createdAt: createdAt(),
});

// One row per browser that enabled notifications; the endpoint identifies it.
export const pushSubscriptions = pgTable('push_subscriptions', {
  id: serial('id').primaryKey(),
  endpoint: text('endpoint').notNull().unique(),
  p256dh: text('p256dh').notNull(),
  auth: text('auth').notNull(),
  createdAt: createdAt(),
});

// One row (id 1) the worker overwrites every 30 seconds; the UI shows "Worker offline" when it is old.
export const workerHeartbeat = pgTable(
  'worker_heartbeat',
  {
    id: integer('id').primaryKey().default(1),
    heartbeatAt: timestamp('heartbeat_at', { withTimezone: true }).notNull(),
  },
  (t) => [check('worker_heartbeat_one_row', sql`${t.id} = 1`)],
);
