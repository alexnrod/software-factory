import { eq } from 'drizzle-orm';
import { transition } from '../../domain/task-state-machine.js';
import type { Db, Tx } from '../connection.js';
import { tasks, type TaskStatus } from '../schema.js';

export type Task = typeof tasks.$inferSelect;
export type NewTask = typeof tasks.$inferInsert;

// Locks the row so two concurrent transitions cannot both pass the state machine check.
export async function setTaskStatus(tx: Tx, id: number, next: TaskStatus, from?: TaskStatus): Promise<Task> {
  const [task] = await tx.select().from(tasks).where(eq(tasks.id, id)).for('update');
  if (!task) throw new Error(`Task ${String(id)} not found`);
  if (from && task.status !== from) throw new Error(`Task ${String(id)} is ${task.status}, expected ${from}`);
  transition(task.status, next);
  const [updated] = await tx.update(tasks).set({ status: next }).where(eq(tasks.id, id)).returning();
  return updated as Task;
}

export function createTaskRepository(db: Db) {
  return {
    async create(data: NewTask): Promise<Task> {
      const [task] = await db.insert(tasks).values(data).returning();
      return task as Task;
    },
    async findById(id: number): Promise<Task | undefined> {
      const [task] = await db.select().from(tasks).where(eq(tasks.id, id));
      return task;
    },
    list(): Promise<Task[]> {
      return db.select().from(tasks).orderBy(tasks.id);
    },
    findByStatus(status: TaskStatus): Promise<Task[]> {
      return db.select().from(tasks).where(eq(tasks.status, status)).orderBy(tasks.id);
    },
    listByProject(projectId: number): Promise<Task[]> {
      return db.select().from(tasks).where(eq(tasks.projectId, projectId)).orderBy(tasks.id);
    },
    listByEpic(epicId: number): Promise<Task[]> {
      return db.select().from(tasks).where(eq(tasks.epicId, epicId)).orderBy(tasks.id);
    },
    async setAttemptCount(id: number, attemptCount: number): Promise<void> {
      await db.update(tasks).set({ attemptCount }).where(eq(tasks.id, id));
    },
    async setEpic(id: number, epicId: number | null): Promise<Task | undefined> {
      const [task] = await db.update(tasks).set({ epicId }).where(eq(tasks.id, id)).returning();
      return task;
    },
    async setPrUrl(id: number, prUrl: string): Promise<void> {
      await db.update(tasks).set({ prUrl }).where(eq(tasks.id, id));
    },
    // Plan and awaiting_approval land together, so an approver never sees a task without its plan.
    storePlan(id: number, plan: Pick<Task, 'plan' | 'readinessStatus' | 'readinessReasons'>): Promise<Task> {
      return db.transaction(async (tx) => {
        await tx.update(tasks).set(plan).where(eq(tasks.id, id));
        return setTaskStatus(tx, id, 'awaiting_approval');
      });
    },
    updateStatus(id: number, status: TaskStatus, from?: TaskStatus): Promise<Task> {
      return db.transaction((tx) => setTaskStatus(tx, id, status, from));
    },
  };
}
