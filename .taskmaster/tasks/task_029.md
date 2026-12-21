# Task ID: 29

**Title:** Create epics table and repository

**Status:** done

**Dependencies:** None

**Priority:** high

**Description:** Add database table `epics` with columns id (serial), title (text), description (text, Markdown), created_at (timestamp). Add nullable `epic_id` foreign key to the existing `tasks` table. Create migration file and epic repository with CRUD operations.

**Details:**

1. Add to `packages/engine/src/db/schema.ts`:
```typescript
export const epics = pgTable('epics', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
```

2. Add `epicId` to tasks table:
```typescript
epicId: integer('epic_id').references(() => epics.id),
```

3. Create migration in `packages/engine/drizzle/` with:
- CREATE TABLE epics
- ALTER TABLE tasks ADD COLUMN epic_id INTEGER REFERENCES epics(id)

4. Create `packages/engine/src/db/repositories/epic-repository.ts` with:
- `create(data: NewEpic): Promise<Epic>`
- `findById(id: number): Promise<Epic | undefined>`
- `list(): Promise<Epic[]>`
- `update(id: number, data: Partial<Epic>): Promise<Epic>`
- `describe(id: number): Promise<EpicWithTasks>` - returns epic with its tasks

5. Add `listByEpic(epicId: number)` to task-repository.

6. Run `npm run db:migrate` to test migration.

**Test Strategy:**

Unit tests in repositories.test.ts: create epic, list epics, update epic, describe epic with tasks, list tasks by epic. Test that tasks can be created with epicId and epic deletion fails if tasks reference it.
