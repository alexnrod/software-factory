import { and, eq, inArray } from 'drizzle-orm';
import type { Db } from '../connection.js';
import { reviewDecisions, reviewRounds } from '../schema.js';

export type ReviewRound = typeof reviewRounds.$inferSelect;
export type ReviewDecision = typeof reviewDecisions.$inferSelect;
export type NewReviewDecision = typeof reviewDecisions.$inferInsert;

export function createReviewRepository(db: Db) {
  return {
    async addRound(data: typeof reviewRounds.$inferInsert): Promise<ReviewRound> {
      const [round] = await db.insert(reviewRounds).values(data).returning();
      return round as ReviewRound;
    },
    listRounds(taskId: number): Promise<ReviewRound[]> {
      return db.select().from(reviewRounds).where(eq(reviewRounds.taskId, taskId)).orderBy(reviewRounds.id);
    },
    async addDecisions(data: NewReviewDecision[]): Promise<void> {
      if (data.length) await db.insert(reviewDecisions).values(data);
    },
    listDecisions(taskId: number): Promise<ReviewDecision[]> {
      return db.select().from(reviewDecisions).where(eq(reviewDecisions.taskId, taskId)).orderBy(reviewDecisions.id);
    },
    /** False positives and intended behavior: the next reviewer must not raise them again. */
    listRejected(taskId: number): Promise<ReviewDecision[]> {
      return db
        .select()
        .from(reviewDecisions)
        .where(and(eq(reviewDecisions.taskId, taskId), inArray(reviewDecisions.judgment, ['false_positive', 'intended'])))
        .orderBy(reviewDecisions.id);
    },
  };
}
