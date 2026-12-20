import { and, eq, inArray } from 'drizzle-orm';
import type { Db } from '../connection.js';
import { reviewDecisions, reviewRounds } from '../schema.js';

export type ReviewRound = typeof reviewRounds.$inferSelect;
export type ReviewDecision = typeof reviewDecisions.$inferSelect;
export type NewReviewDecision = typeof reviewDecisions.$inferInsert;
type Resolution = 'fixed' | 'rejected' | 'open';

export function createReviewRepository(db: Db) {
  return {
    async addRound(data: typeof reviewRounds.$inferInsert): Promise<ReviewRound> {
      const [round] = await db.insert(reviewRounds).values(data).returning();
      return round as ReviewRound;
    },
    listRounds(taskId: number): Promise<ReviewRound[]> {
      return db.select().from(reviewRounds).where(eq(reviewRounds.taskId, taskId)).orderBy(reviewRounds.id);
    },
    /**
     * Rounds in order, each with its findings, the count per severity and the fix run's decisions. A finding's resolution comes
     * from the decision of the same round whose text starts with the finding's `path:line` and a space, as the review-fix prompt asks.
     */
    async listRoundsWithDecisions(taskId: number) {
      const [rounds, decisions] = await Promise.all([this.listRounds(taskId), this.listDecisions(taskId)]);
      return rounds.map(({ round, reviewUrl, findings, createdAt }) => {
        const own = decisions.filter((d) => d.round === round).map(({ finding, judgment, reason }) => ({ finding, judgment, reason }));
        const bySeverity: Record<string, number> = {};
        for (const f of findings) bySeverity[f.severity] = (bySeverity[f.severity] ?? 0) + 1;
        return {
          round,
          reviewUrl,
          createdAt,
          bySeverity,
          findings: findings.map((f) => {
            const at = `${f.path}:${String(f.line)}`;
            const judgment = own.find((d) => d.finding === at || d.finding.startsWith(`${at} `))?.judgment;
            const resolution: Resolution = !judgment ? 'open' : judgment === 'real_issue' ? 'fixed' : 'rejected';
            return { ...f, resolution };
          }),
          decisions: own,
        };
      });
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
