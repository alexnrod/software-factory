# Task ID: 26

**Title:** Integration test: full task lifecycle

**Status:** done

**Dependencies:** 15 ✓, 17 ✓

**Priority:** high

**Description:** Create end-to-end integration test covering the complete task lifecycle from creation through planning, approval, implementation, verification, and PR creation.

**Details:**

1. Create packages/engine/src/__tests__/integration/full-lifecycle.test.ts
2. Set up: temporary git repos (bare remote + clone), factory_test DB, FakeAgentDriver, FakeGitHost
3. Test scenarios:
   a. Happy path: task created → planning → approved → implementing → verify passes → PR created → merged → done
   b. Verify retry: implementation done → check fails → agent fixes → check passes
   c. Max retries: 3 failed verifications → task failed
   d. Reject path: planning done → rejected with comment → back to backlog
   e. PR closed: in review → PR closed → task rejected
4. Verify all database records correct at each stage

```typescript
// packages/engine/src/__tests__/integration/full-lifecycle.test.ts
describe('Full task lifecycle', () => {
  let db: DrizzleDb;
  let tempRepoDir: string;
  let fakeAgent: FakeAgentDriver;
  let fakeGitHost: FakeGitHost;
  
  beforeEach(async () => {
    tempRepoDir = await createTempGitRepo();
    db = await connectTestDb();
    fakeAgent = new FakeAgentDriver('./fixtures/success.json');
    fakeGitHost = new FakeGitHost();
  });
  
  it('completes happy path from backlog to done', async () => {
    // Create project and task
    const project = await projects.create({ ... });
    const task = await tasks.create({ projectId: project.id, title: 'Test task' });
    
    // Start planning
    await runner.startPlanning(task.id);
    expect((await tasks.findById(task.id)).status).toBe('awaiting_approval');
    
    // Approve
    await approvals.create({ taskId: task.id, decision: 'approve' });
    await tasks.updateStatus(task.id, 'implementing');
    
    // ... continue through implementation, verify, PR
  });
});
```

**Test Strategy:**

This IS the integration test. Run with 'pnpm test' against factory_test database. All scenarios must pass with 100% of expected state transitions verified.
