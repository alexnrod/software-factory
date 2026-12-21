# Task ID: 33

**Title:** Replace readiness with structured status and reasons

**Status:** done

**Dependencies:** None

**Priority:** high

**Description:** Replace the free-text `readiness_assessment` column with a structured format: status ('ready' | 'needs_info') and a list of reasons. Update the planning stage to parse and store this format. Create a migration to convert existing rows.

**Details:**

1. Update schema in `packages/engine/src/db/schema.ts`:

```typescript
export const readinessStatus = pgEnum('readiness_status', ['ready', 'needs_info']);

// In tasks table:
readinessStatus: readinessStatus('readiness_status'),
readinessReasons: jsonb('readiness_reasons').$type<string[]>().default([]),
```

2. Create migration:
```sql
CREATE TYPE readiness_status AS ENUM ('ready', 'needs_info');
ALTER TABLE tasks ADD COLUMN readiness_status readiness_status;
ALTER TABLE tasks ADD COLUMN readiness_reasons jsonb DEFAULT '[]';

-- Migrate existing data: if readiness_assessment exists, set needs_info with text as single reason
UPDATE tasks SET 
  readiness_status = 'needs_info',
  readiness_reasons = jsonb_build_array(readiness_assessment)
WHERE readiness_assessment IS NOT NULL;

ALTER TABLE tasks DROP COLUMN readiness_assessment;
```

3. Update `storePlan` in task-repository to accept new format:
```typescript
storePlan(id: number, plan: { plan: string; readinessStatus: 'ready' | 'needs_info'; readinessReasons: string[] }): Promise<Task>
```

4. Update planning-stage.ts to parse structured output from agent. The planning prompt should ask for JSON: `{ "status": "ready" | "needs_info", "reasons": ["..."] }`

**Test Strategy:**

Migration test: existing tasks with readiness_assessment are migrated to needs_info with text as reason. Repository tests: storePlan with structured readiness. API tests: task describe returns readinessStatus and readinessReasons.
