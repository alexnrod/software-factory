import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { Db } from '../connection.js';
import { runEvents, runs } from '../schema.js';

export type Run = typeof runs.$inferSelect;
export type NewRun = typeof runs.$inferInsert;
export type RunEventRow = typeof runEvents.$inferSelect;
export type NewRunEvent = typeof runEvents.$inferInsert;
export type RunResult = Pick<Run, 'status' | 'cost' | 'tokens' | 'exitReason'>;

export function createRunRepository(db: Db) {
  return {
    async create(data: NewRun): Promise<Run> {
      const [run] = await db.insert(runs).values(data).returning();
      return run as Run;
    },
    async findById(id: number): Promise<Run | undefined> {
      const [run] = await db.select().from(runs).where(eq(runs.id, id));
      return run;
    },
    listByTask(taskId: number): Promise<Run[]> {
      return db.select().from(runs).where(eq(runs.taskId, taskId)).orderBy(runs.id);
    },
    async finish(id: number, result: RunResult): Promise<Run> {
      const [run] = await db
        .update(runs)
        .set({ ...result, finishedAt: new Date() })
        .where(eq(runs.id, id))
        .returning();
      if (!run) throw new Error(`Run ${String(id)} not found`);
      return run;
    },
    async heartbeat(id: number): Promise<void> {
      await db.update(runs).set({ heartbeatAt: new Date() }).where(eq(runs.id, id));
    },
    async appendEvent(data: NewRunEvent): Promise<RunEventRow> {
      const [event] = await db.insert(runEvents).values(data).returning();
      return event as RunEventRow;
    },
    listEvents(runId: number): Promise<RunEventRow[]> {
      return db.select().from(runEvents).where(eq(runEvents.runId, runId)).orderBy(asc(runEvents.sequence));
    },
    /** Session of the newest implementing or verifying run with a result; review runs are fresh sessions. */
    async latestSessionId(taskId: number): Promise<string | undefined> {
      const [row] = await db
        .select({ payload: runEvents.payload })
        .from(runEvents)
        .innerJoin(runs, eq(runs.id, runEvents.runId))
        .where(and(eq(runs.taskId, taskId), inArray(runs.stage, ['implementing', 'verifying']), eq(runEvents.eventType, 'result')))
        .orderBy(desc(runEvents.id))
        .limit(1);
      return (row?.payload as { sessionId?: string } | undefined)?.sessionId;
    },
  };
}
