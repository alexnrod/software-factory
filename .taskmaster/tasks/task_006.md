# Task ID: 6

**Title:** Create database access layer

**Status:** done

**Dependencies:** 4 ✓, 5 ✓

**Priority:** high

**Description:** Implement repository pattern for projects, tasks, runs, run_events, and approvals with Drizzle queries, including connection pool setup and transaction support.

**Details:**

1. Create packages/engine/src/db/connection.ts with pg Pool and Drizzle instance
2. Create packages/engine/src/db/repositories/project-repository.ts
3. Create packages/engine/src/db/repositories/task-repository.ts integrating state machine
4. Create packages/engine/src/db/repositories/run-repository.ts
5. Create packages/engine/src/db/repositories/approval-repository.ts
6. Use transactions for state changes that involve multiple tables
7. Export factory function that accepts database URL for testability

```typescript
// packages/engine/src/db/repositories/task-repository.ts
export function createTaskRepository(db: DrizzleDb) {
  return {
    async create(data: NewTask): Promise<Task> { ... },
    async findById(id: number): Promise<Task | null> { ... },
    async findByStatus(status: TaskStatus): Promise<Task[]> { ... },
    async updateStatus(id: number, status: TaskStatus): Promise<Task> {
      // Uses state machine to validate transition
    },
    async listByProject(projectId: number): Promise<Task[]> { ... },
  };
}
```

**Test Strategy:**

Integration tests against factory_test database: CRUD operations for each entity, state transitions via task repository respect state machine rules, transactions rollback on error.
