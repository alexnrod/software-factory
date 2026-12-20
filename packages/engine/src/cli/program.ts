import { Command, InvalidArgumentError, Option } from 'commander';
import type { Db } from '../db/connection.js';
import { createApprovalRepository } from '../db/repositories/approval-repository.js';
import { createEpicRepository } from '../db/repositories/epic-repository.js';
import { createProjectRepository } from '../db/repositories/project-repository.js';
import { createTaskRepository } from '../db/repositories/task-repository.js';
import { taskPriority } from '../db/schema.js';

function id(value: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) throw new InvalidArgumentError('Not a positive integer.');
  return n;
}

function table(rows: string[][]): string {
  const widths = rows[0]?.map((_, i) => Math.max(...rows.map((r) => (r[i] ?? '').length))) ?? [];
  return rows.map((r) => r.map((c, i) => c.padEnd(widths[i] ?? 0)).join('  ').trimEnd()).join('\n');
}

export function createProgram(db: Db, log: (text: string) => void): Command {
  const projects = createProjectRepository(db);
  const tasks = createTaskRepository(db);
  const approvals = createApprovalRepository(db);
  const epics = createEpicRepository(db);
  const program = new Command('factory').version('0.1.0');

  const project = program.command('project').description('Manage projects');
  project
    .command('add')
    .description('Add a target repository')
    .requiredOption('--name <name>', 'Project name')
    .requiredOption('--clone-path <path>', 'Local clone path')
    .requiredOption('--repo <owner/repo>', 'GitHub repository')
    .option('--branch <branch>', 'Default branch', 'main')
    .option('--check <commands...>', 'Check commands, run in order')
    .option('--max-review-rounds <n>', 'Review rounds per PR', id, 3)
    .action(async (o: { name: string; clonePath: string; repo: string; branch: string; check?: string[]; maxReviewRounds: number }) => {
      const created = await projects.create({
        name: o.name,
        clonePath: o.clonePath,
        githubRepo: o.repo,
        defaultBranch: o.branch,
        checkCommands: o.check ?? [],
        maxReviewRounds: o.maxReviewRounds,
      });
      log(`Project ${String(created.id)} ${created.name} added`);
    });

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

  const task = program.command('task').description('Manage tasks');
  task
    .command('add')
    .description('Add a task to the backlog')
    .requiredOption('--project <id>', 'Project ID', id)
    .requiredOption('--title <title>', 'Task title')
    .option('--description <description>', 'Task description', '')
    .addOption(new Option('--priority <priority>', 'Priority').choices(taskPriority.enumValues).default('medium'))
    .option('--epic <id>', 'Epic ID', id)
    .action(async (o: { project: number; title: string; description: string; priority: 'high' | 'medium' | 'low'; epic?: number }) => {
      if (!(await projects.findById(o.project))) throw new Error(`Project ${String(o.project)} not found`);
      if (o.epic !== undefined && !(await epics.findById(o.epic))) throw new Error(`Epic ${String(o.epic)} not found`);
      const created = await tasks.create({
        projectId: o.project,
        title: o.title,
        description: o.description,
        priority: o.priority,
        epicId: o.epic ?? null,
      });
      log(`Task ${String(created.id)} added to the backlog`);
    });

  task
    .command('list')
    .description('List all tasks')
    .action(async () => {
      const rows = (await tasks.list()).map((t) => [String(t.id), String(t.projectId), t.status, t.priority, t.title]);
      log(rows.length ? table([['ID', 'PROJECT', 'STATUS', 'PRIORITY', 'TITLE'], ...rows]) : 'No tasks');
    });

  task
    .command('show')
    .description('Show one task')
    .argument('<id>', 'Task ID', id)
    .action(async (taskId: number) => {
      const t = await tasks.findById(taskId);
      if (!t) throw new Error(`Task ${String(taskId)} not found`);
      const fields: [string, string][] = [
        ['ID', String(t.id)],
        ['Project', String(t.projectId)],
        ['Title', t.title],
        ['Status', t.status],
        ['Priority', t.priority],
        ['Attempts', String(t.attemptCount)],
        ['Created', t.createdAt.toISOString()],
        ['Description', t.description],
        ['Plan', t.plan ?? ''],
      ];
      log(fields.map(([k, v]) => `${`${k}:`.padEnd(13)}${v}`).join('\n'));
    });

  task
    .command('approve')
    .description('Approve the plan of a task awaiting approval')
    .argument('<id>', 'Task ID', id)
    .option('--comment <comment>', 'Comment')
    .action(async (taskId: number, o: { comment?: string }) => {
      await approvals.decide(taskId, 'approve', o.comment);
      log(`Task ${String(taskId)} approved, moved to implementing`);
    });

  task
    .command('reject')
    .description('Reject the plan of a task awaiting approval')
    .argument('<id>', 'Task ID', id)
    .requiredOption('--comment <comment>', 'Why the plan is rejected')
    .action(async (taskId: number, o: { comment: string }) => {
      await approvals.decide(taskId, 'reject', o.comment);
      log(`Task ${String(taskId)} rejected, moved to backlog`);
    });

  return program;
}
