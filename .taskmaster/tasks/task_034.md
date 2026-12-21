# Task ID: 34

**Title:** Add review rounds endpoint

**Status:** done

**Dependencies:** None

**Priority:** medium

**Description:** Add `GET /api/tasks/:id/review-rounds` endpoint that returns rounds with findings per severity, review URL, and the decisions list (resolved/declined findings).

**Details:**

1. Create in review-repository or extend run-repository:

```typescript
async function getReviewRoundsWithDecisions(taskId: number) {
  const rounds = await db.select().from(reviewRounds).where(eq(reviewRounds.taskId, taskId)).orderBy(reviewRounds.round);
  const decisions = await db.select().from(reviewDecisions).where(eq(reviewDecisions.taskId, taskId));
  
  return rounds.map(r => ({
    round: r.round,
    reviewUrl: r.reviewUrl,
    findings: r.findings.map(f => ({
      ...f,
      resolution: decisions.find(d => d.round === r.round && d.finding === f.comment)?.judgment ?? 'open'
    })),
    findingsBySeverity: {
      must: r.findings.filter(f => f.severity === 'must').length,
      should: r.findings.filter(f => f.severity === 'should').length,
      nice: r.findings.filter(f => f.severity === 'nice').length
    },
    decisions: decisions.filter(d => d.round === r.round).map(d => ({ finding: d.finding, judgment: d.judgment, reason: d.reason }))
  }));
}
```

2. Add endpoint to server.ts:
```typescript
app.get<Id>('/api/tasks/:id/review-rounds', { schema: { params: idParams } }, async (req) => {
  if (!(await tasks.findById(req.params.id))) throw notFound('Task', req.params.id);
  return reviews.getReviewRoundsWithDecisions(req.params.id);
});
```

**Test Strategy:**

API tests: returns empty array for task with no reviews, returns rounds with findings grouped by severity, includes decisions with judgment and reason, 404 for unknown task.
