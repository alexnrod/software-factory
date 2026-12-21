# Task ID: 7

**Title:** Implement CLI with commander

**Status:** done

**Dependencies:** 6 ✓

**Priority:** high

**Description:** Create the CLI entry point using commander with commands: project add, task add, task list, task show. Wire to database repositories.

**Details:**

1. Install commander in engine package
2. Create packages/engine/src/cli/index.ts as entry point
3. Create packages/engine/src/cli/commands/project.ts with 'add' subcommand
4. Create packages/engine/src/cli/commands/task.ts with add, list, show subcommands
5. Add bin entry to package.json pointing to compiled CLI
6. Read DATABASE_URL from environment or .env file
7. Format output as tables for list, structured for show

```typescript
// packages/engine/src/cli/index.ts
import { program } from 'commander';
import { projectCommand } from './commands/project.js';
import { taskCommand } from './commands/task.js';

program
  .name('factory')
  .version('0.1.0');

program.addCommand(projectCommand);
program.addCommand(taskCommand);

program.parse();
```

```typescript
// packages/engine/src/cli/commands/task.ts
export const taskCommand = new Command('task')
  .description('Manage tasks');

taskCommand
  .command('add')
  .requiredOption('--project <id>', 'Project ID')
  .requiredOption('--title <title>', 'Task title')
  .option('--description <desc>', 'Task description')
  .option('--priority <priority>', 'Priority: high, medium, low', 'medium')
  .action(async (opts) => { ... });
```

**Test Strategy:**

CLI integration tests: 'factory project add' creates a project in DB, 'factory task add' creates task with backlog status, 'factory task list' shows all tasks, 'factory task show <id>' displays task details. Test against factory_test.
