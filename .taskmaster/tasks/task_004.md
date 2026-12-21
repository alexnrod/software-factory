# Task ID: 4

**Title:** Set up Drizzle ORM with initial schema

**Status:** done

**Dependencies:** 2 ✓, 3 ✓

**Priority:** high

**Description:** Install and configure Drizzle ORM in packages/engine with the schema for projects, tasks, runs, run_events, and approvals tables. Create the first migration.

**Details:**

1. Install drizzle-orm, drizzle-kit, pg, @types/pg in engine package
2. Create packages/engine/src/db/schema.ts with all tables:
   - projects: id, name, clone_path, github_repo, default_branch, check_commands
   - tasks: id, project_id, title, description, priority, status, attempt_count, plan, readiness_assessment, created_at, updated_at
   - runs: id, task_id, stage (planning|implementing|verifying), status, started_at, finished_at, cost, tokens, exit_reason
   - run_events: id, run_id, sequence, event_type, payload, timestamp
   - approvals: id, task_id, decision (approve|reject), comment, created_at
3. Create drizzle.config.ts pointing to schema and migrations folder
4. Add db:generate and db:migrate scripts
5. Generate and apply first migration

```typescript
// packages/engine/src/db/schema.ts
import { pgTable, serial, text, integer, timestamp, jsonb, pgEnum } from 'drizzle-orm/pg-core';

export const taskStatus = pgEnum('task_status', [
  'backlog', 'planning', 'awaiting_approval', 'implementing', 'verifying', 'review', 'done', 'failed', 'rejected'
]);

export const projects = pgTable('projects', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  clonePath: text('clone_path').notNull(),
  githubRepo: text('github_repo').notNull(),
  defaultBranch: text('default_branch').notNull().default('main'),
  checkCommands: jsonb('check_commands').$type<string[]>().notNull(),
});
// ... rest of schema
```

**Test Strategy:**

Run 'pnpm db:migrate', connect to factory database, verify all tables exist with correct columns using 'psql -c "\dt" and "\d <table>"'.
