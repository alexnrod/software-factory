import { count, eq, isNotNull, sql } from 'drizzle-orm';
import type { Db } from '../connection.js';
import { epics, runs, tasks, taskStatus, type TaskStatus } from '../schema.js';
import type { Task } from './task-repository.js';

export type Epic = typeof epics.$inferSelect;
export type NewEpic = typeof epics.$inferInsert;
export type TaskCounts = Record<TaskStatus, number>;
export type EpicSummary = Epic & { taskCounts: TaskCounts };
export type EpicDetail = EpicSummary & { tasks: Task[]; cost: number; tokens: number; runs: number };

const zeroCounts = () => Object.fromEntries(taskStatus.enumValues.map((s) => [s, 0])) as TaskCounts;

export function createEpicRepository(db: Db) {
  // Counts per task status; the client groups them into board groups.
  async function countsByEpic(epicId?: number): Promise<Map<number, TaskCounts>> {
    const rows = await db
      .select({ epicId: tasks.epicId, status: tasks.status, n: count() })
      .from(tasks)
      .where(epicId === undefined ? isNotNull(tasks.epicId) : eq(tasks.epicId, epicId))
      .groupBy(tasks.epicId, tasks.status);
    const result = new Map<number, TaskCounts>();
    for (const row of rows) {
      if (row.epicId === null) continue;
      const counts = result.get(row.epicId) ?? zeroCounts();
      counts[row.status] = row.n;
      result.set(row.epicId, counts);
    }
    return result;
  }

  return {
    async create(data: NewEpic): Promise<Epic> {
      const [epic] = await db.insert(epics).values(data).returning();
      return epic as Epic;
    },
    async findById(id: number): Promise<Epic | undefined> {
      const [epic] = await db.select().from(epics).where(eq(epics.id, id));
      return epic;
    },
    list(): Promise<Epic[]> {
      return db.select().from(epics).orderBy(epics.id);
    },
    async listWithCounts(): Promise<EpicSummary[]> {
      const [all, counts] = await Promise.all([db.select().from(epics).orderBy(epics.id), countsByEpic()]);
      return all.map((epic) => ({ ...epic, taskCounts: counts.get(epic.id) ?? zeroCounts() }));
    },
    async update(id: number, data: Partial<Pick<Epic, 'title' | 'description'>>): Promise<Epic> {
      const [epic] = await db.update(epics).set(data).where(eq(epics.id, id)).returning();
      if (!epic) throw new Error(`Epic ${String(id)} not found`);
      return epic;
    },
    async describe(id: number): Promise<EpicDetail | undefined> {
      const [epic] = await db.select().from(epics).where(eq(epics.id, id));
      if (!epic) return undefined;
      const [epicTasks, counts, [totals]] = await Promise.all([
        db.select().from(tasks).where(eq(tasks.epicId, id)).orderBy(tasks.id),
        countsByEpic(id),
        db
          .select({
            cost: sql<number>`coalesce(sum(${runs.cost}), 0)`.mapWith(Number),
            tokens: sql<number>`coalesce(sum(${runs.tokens}), 0)`.mapWith(Number),
            runs: count(),
          })
          .from(runs)
          .innerJoin(tasks, eq(runs.taskId, tasks.id))
          .where(eq(tasks.epicId, id)),
      ]);
      return { ...epic, taskCounts: counts.get(id) ?? zeroCounts(), tasks: epicTasks, cost: totals?.cost ?? 0, tokens: totals?.tokens ?? 0, runs: totals?.runs ?? 0 };
    },
  };
}
