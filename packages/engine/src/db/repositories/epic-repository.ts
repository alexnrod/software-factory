import { eq } from 'drizzle-orm';
import type { Db } from '../connection.js';
import { epics, tasks } from '../schema.js';
import type { Task } from './task-repository.js';

export type Epic = typeof epics.$inferSelect;
export type NewEpic = typeof epics.$inferInsert;

export function createEpicRepository(db: Db) {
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
    async update(id: number, data: Partial<Pick<Epic, 'title' | 'description'>>): Promise<Epic> {
      const [epic] = await db.update(epics).set(data).where(eq(epics.id, id)).returning();
      if (!epic) throw new Error(`Epic ${String(id)} not found`);
      return epic;
    },
    async describe(id: number): Promise<(Epic & { tasks: Task[] }) | undefined> {
      const [epic] = await db.select().from(epics).where(eq(epics.id, id));
      if (!epic) return undefined;
      return { ...epic, tasks: await db.select().from(tasks).where(eq(tasks.epicId, id)).orderBy(tasks.id) };
    },
  };
}
