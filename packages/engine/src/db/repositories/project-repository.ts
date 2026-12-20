import { eq } from 'drizzle-orm';
import type { Db } from '../connection.js';
import { projects } from '../schema.js';

export type Project = typeof projects.$inferSelect;
export type NewProject = typeof projects.$inferInsert;

export function createProjectRepository(db: Db) {
  return {
    async create(data: NewProject): Promise<Project> {
      const [project] = await db.insert(projects).values(data).returning();
      return project as Project;
    },
    async findById(id: number): Promise<Project | undefined> {
      const [project] = await db.select().from(projects).where(eq(projects.id, id));
      return project;
    },
    async findByName(name: string): Promise<Project | undefined> {
      const [project] = await db.select().from(projects).where(eq(projects.name, name));
      return project;
    },
    list(): Promise<Project[]> {
      return db.select().from(projects).orderBy(projects.id);
    },
  };
}
