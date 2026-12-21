# Task ID: 17

**Title:** Add approval CLI commands and enforcement

**Status:** done

**Dependencies:** 7 ✓, 16 ✓

**Priority:** high

**Description:** Add 'factory task approve' and 'factory task reject --comment' CLI commands. Enforce that implementation only proceeds after approval.

**Details:**

1. Add approve subcommand to task CLI
2. Add reject subcommand with required --comment option
3. Create approval record in database
4. approve: transitions task from awaiting_approval to implementing
5. reject: transitions task from awaiting_approval to backlog
6. Modify runner to check for approval before implementation stage

```typescript
// packages/engine/src/cli/commands/task.ts
taskCommand
  .command('approve')
  .requiredOption('--id <id>', 'Task ID')
  .action(async (opts) => {
    const task = await tasks.findById(opts.id);
    if (task.status !== 'awaiting_approval') {
      console.error('Task is not awaiting approval');
      process.exit(1);
    }
    await approvals.create({ taskId: task.id, decision: 'approve' });
    await tasks.updateStatus(task.id, 'implementing');
    console.log(`Task ${task.id} approved, moving to implementation`);
  });

taskCommand
  .command('reject')
  .requiredOption('--id <id>', 'Task ID')
  .requiredOption('--comment <comment>', 'Rejection reason')
  .action(async (opts) => {
    await approvals.create({ taskId: opts.id, decision: 'reject', comment: opts.comment });
    await tasks.updateStatus(opts.id, 'backlog');
  });
```

**Test Strategy:**

CLI tests: approve creates approval record and moves to implementing, reject creates record with comment and moves to backlog, approving non-awaiting task fails. Integration: runner refuses to implement without approval.
