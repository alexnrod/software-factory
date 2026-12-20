import { eq } from 'drizzle-orm';
import type { Db } from '../connection.js';
import { approvals } from '../schema.js';
import { setTaskStatus, type Task } from './task-repository.js';

export type Approval = typeof approvals.$inferSelect;
export type Decision = Approval['decision'];

export function createApprovalRepository(db: Db) {
  return {
    // Records the decision and moves the task in one transaction: approve → implementing, reject → backlog.
    decide(taskId: number, decision: Decision, comment?: string): Promise<{ approval: Approval; task: Task }> {
      return db.transaction(async (tx) => {
        const task = await setTaskStatus(tx, taskId, decision === 'approve' ? 'implementing' : 'backlog');
        const [approval] = await tx.insert(approvals).values({ taskId, decision, comment }).returning();
        return { approval: approval as Approval, task };
      });
    },
    listByTask(taskId: number): Promise<Approval[]> {
      return db.select().from(approvals).where(eq(approvals.taskId, taskId)).orderBy(approvals.id);
    },
  };
}
