import { and, asc, desc, eq, inArray, lt } from 'drizzle-orm';
import { canTransition } from '../../domain/task-state-machine.js';
import type { Db } from '../connection.js';
import { runEvents, runs, tasks, workerHeartbeat } from '../schema.js';
import { setTaskStatus } from './task-repository.js';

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
    async workerBeat(): Promise<void> {
      const heartbeatAt = new Date();
      await db.insert(workerHeartbeat).values({ heartbeatAt }).onConflictDoUpdate({ target: workerHeartbeat.id, set: { heartbeatAt } });
    },
    async lastWorkerHeartbeat(): Promise<Date | null> {
      const [row] = await db.select().from(workerHeartbeat);
      return row?.heartbeatAt ?? null;
    },
    /** On worker startup: fails running runs whose heartbeat is older than `staleMs`, and their tasks. Runs never claimed have no heartbeat and stay queued. */
    failStale(staleMs = 5 * 60_000): Promise<Run[]> {
      return db.transaction(async (tx) => {
        const failed = await tx
          .update(runs)
          .set({ status: 'failed', exitReason: 'worker restarted', finishedAt: new Date() })
          .where(and(eq(runs.status, 'running'), lt(runs.heartbeatAt, new Date(Date.now() - staleMs))))
          .returning();
        for (const run of failed) {
          const [task] = await tx.select({ status: tasks.status }).from(tasks).where(eq(tasks.id, run.taskId));
          if (task && canTransition(task.status, 'failed')) await setTaskStatus(tx, run.taskId, 'failed');
        }
        return failed;
      });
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
