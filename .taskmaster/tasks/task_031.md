# Task ID: 31

**Title:** Add CLI commands for epics

**Status:** done

**Dependencies:** 29 ✓

**Priority:** medium

**Description:** Add `factory epic add` and `factory epic list` commands. Extend `factory task add` with `--epic` option to associate a task with an epic.

**Details:**

1. Update `packages/engine/src/cli/program.ts`:

```typescript
const epic = program.command('epic').description('Manage epics');

epic
  .command('add')
  .description('Create an epic')
  .requiredOption('--title <title>', 'Epic title')
  .option('--description <description>', 'Epic description', '')
  .action(async (o: { title: string; description: string }) => {
    const created = await epics.create({ title: o.title, description: o.description });
    log(`Epic ${String(created.id)} created`);
  });

epic
  .command('list')
  .description('List all epics')
  .action(async () => {
    const rows = (await epics.list()).map((e) => [String(e.id), e.title]);
    log(rows.length ? table([['ID', 'TITLE'], ...rows]) : 'No epics');
  });
```

2. Add `--epic` option to `task add`:
```typescript
.option('--epic <id>', 'Epic ID', id)
```

3. In task add action:
```typescript
if (o.epic && !(await epics.findById(o.epic))) throw new Error(`Epic ${String(o.epic)} not found`);
const created = await tasks.create({ ..., epicId: o.epic ?? null });
```

**Test Strategy:**

CLI unit tests in program.test.ts: `factory epic add --title` creates epic, `factory epic list` shows epics, `factory task add --epic` links task to epic, error if epic not found.
