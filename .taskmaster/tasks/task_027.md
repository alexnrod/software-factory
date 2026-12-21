# Task ID: 27

**Title:** Implement review stage with ponytail-review rounds

**Status:** done

**Dependencies:** 6 ✓, 10 ✓, 14 ✓, 15 ✓

**Priority:** high

**Description:** After PR opens, run iterative review rounds: each round spawns a fresh agent applying ponytail-review to post a GitHub review with inline comments, then a fix run judges each finding (real issue, false positive, intended), applies fixes, runs checks, commits, and resolves threads. Store rounds and decisions in Postgres.

**Details:**

1. Add database schema for review rounds and decisions:
   - Add migration for `review_rounds` table: id, task_id, round_number, review_url, findings_count, created_at
   - Add migration for `review_decisions` table: id, task_id, finding_id, file_path, line, comment_body, decision (real_issue|false_positive|intended), reason, resolved_at
   - Add `max_review_rounds` column to projects table (default 3)

2. Create packages/engine/src/runner/review-stage.ts:
   - ReviewRound interface with round number, findings, review URL
   - ReviewDecision interface with finding details and judgment
   - ReviewStage class orchestrating the full review loop

3. Implement the review round loop:
```typescript
export class ReviewStage {
  constructor(
    private agent: AgentDriver,
    private gitHost: GitHost,
    private tasks: TaskRepository,
    private runs: RunRepository,
    private reviewRounds: ReviewRoundRepository,
    private decisions: DecisionRepository,
    private maxRounds = 3,
  ) {}

  async runReviews(task: Task, project: Project, pr: PR, worktreePath: string): Promise<void> {
    const existingDecisions = await this.decisions.findByTask(task.id);
    
    for (let round = 1; round <= this.maxRounds; round++) {
      // Reviewer run: fresh agent with ponytail-review skill
      const reviewPrompt = this.buildReviewPrompt(task, existingDecisions);
      const reviewRun = await this.runs.create({ taskId: task.id, stage: 'reviewing' });
      
      let findings: Finding[] = [];
      for await (const event of this.agent.run({
        worktreePath,
        prompt: reviewPrompt,
        turnLimit: 50,
        timeoutMs: 300000,
      })) {
        await this.runs.storeEvent(reviewRun.id, event);
        if (event.type === 'result') {
          findings = this.parseFindings(event);
        }
      }
      
      if (findings.length === 0) {
        await this.reviewRounds.create({ taskId: task.id, roundNumber: round, findingsCount: 0 });
        return; // Done: no findings
      }
      
      // Post GitHub review with inline comments
      const review = await this.gitHost.createReview({
        owner: project.githubRepo.split('/')[0],
        repo: project.githubRepo.split('/')[1],
        prNumber: pr.number,
        event: 'COMMENT',
        comments: findings.map(f => ({
          path: f.path,
          line: f.line,
          body: `**ponytail-review (round ${round}): ${f.severity}**\n\n${f.comment}`,
        })),
      });
      
      await this.reviewRounds.create({
        taskId: task.id,
        roundNumber: round,
        reviewUrl: review.url,
        findingsCount: findings.length,
      });
      
      // Fix run: judge each finding and act
      await this.runFixCycle(task, project, worktreePath, pr, findings, round);
    }
  }

  private async runFixCycle(
    task: Task,
    project: Project,
    worktreePath: string,
    pr: PR,
    findings: Finding[],
    round: number,
  ): Promise<void> {
    const fixPrompt = this.buildFixPrompt(findings);
    const fixRun = await this.runs.create({ taskId: task.id, stage: 'reviewing' });
    
    for await (const event of this.agent.run({
      worktreePath,
      prompt: fixPrompt,
      turnLimit: 100,
      timeoutMs: 600000,
    })) {
      await this.runs.storeEvent(fixRun.id, event);
    }
    
    // Parse decisions from fix run output
    const decisions = this.parseDecisions(fixRun);
    for (const decision of decisions) {
      await this.decisions.create({
        taskId: task.id,
        findingId: decision.findingId,
        filePath: decision.path,
        line: decision.line,
        commentBody: decision.comment,
        decision: decision.judgment, // real_issue, false_positive, intended
        reason: decision.reason,
      });
      
      // Resolve thread if real_issue (fixed) or false_positive/intended (answered)
      if (decision.judgment !== 'real_issue' || decision.fixed) {
        await this.gitHost.resolveReviewThread({
          owner: project.githubRepo.split('/')[0],
          repo: project.githubRepo.split('/')[1],
          prNumber: pr.number,
          threadId: decision.threadId,
          reply: decision.reply,
        });
      }
      // Human-rejected threads stay open
    }
    
    // Run checks after fixes
    const checkResult = await this.runChecks(project.checkCommands, worktreePath);
    if (!checkResult.success) {
      // Commit what we have, checks will be fixed by PR watcher
    }
    
    // Commit and push
    await this.commitAndPush(worktreePath, `fix: address review round ${round} findings`);
  }

  private buildReviewPrompt(task: Task, existingDecisions: Decision[]): string {
    const rejectedContext = existingDecisions
      .filter(d => d.decision === 'false_positive' || d.decision === 'intended')
      .map(d => `- ${d.filePath}:${d.line}: ${d.reason}`)
      .join('\n');
    
    return `Apply the ponytail-review skill to review this PR.

Previous decisions (do not raise these again):
${rejectedContext || 'None'}

Post ONE GitHub review with event COMMENT. For each finding, prefix the comment with:
**ponytail-review (round N): <Must fix|Should fix|Nice to have>**`;
  }
}
```

4. Extend GitHost interface for review operations:
```typescript
// Add to packages/engine/src/runner/git-host.ts
export interface GitHost {
  // ... existing methods
  createReview(options: CreateReviewOptions): Promise<Review>;
  resolveReviewThread(options: ResolveThreadOptions): Promise<void>;
  getReviewComments(owner: string, repo: string, prNumber: number): Promise<ReviewComment[]>;
}

export interface CreateReviewOptions {
  owner: string;
  repo: string;
  prNumber: number;
  event: 'COMMENT' | 'APPROVE' | 'REQUEST_CHANGES';
  body?: string;
  comments: Array<{ path: string; line: number; body: string }>;
}
```

5. Extend FakeGitHost to record review operations:
```typescript
export class FakeGitHost implements GitHost {
  public reviewCalls: CreateReviewOptions[] = [];
  public resolvedThreads: string[] = [];
  
  async createReview(options: CreateReviewOptions): Promise<Review> {
    this.reviewCalls.push(options);
    return { id: this.reviewCalls.length, url: `https://github.com/review/${this.reviewCalls.length}` };
  }
  
  async resolveReviewThread(options: ResolveThreadOptions): Promise<void> {
    this.resolvedThreads.push(options.threadId);
  }
}
```

6. Create packages/engine/src/db/repositories/review-repository.ts:
```typescript
export function createReviewRoundRepository(db: DrizzleDb) {
  return {
    async create(data: NewReviewRound): Promise<ReviewRound> { ... },
    async findByTask(taskId: number): Promise<ReviewRound[]> { ... },
    async getLatestRound(taskId: number): Promise<ReviewRound | null> { ... },
  };
}

export function createDecisionRepository(db: DrizzleDb) {
  return {
    async create(data: NewDecision): Promise<Decision> { ... },
    async findByTask(taskId: number): Promise<Decision[]> { ... },
    async findRejected(taskId: number): Promise<Decision[]> { ... },
  };
}
```

7. Create prompt templates in packages/engine/prompts/:
   - review-round.md: Instructions for ponytail-review agent run
   - fix-round.md: Instructions for judging and fixing findings

8. Integrate with PR manager (task 15):
   - After PR created and in 'review' state, trigger review stage
   - Review stage completes when: no findings in a round OR max rounds reached
   - Task stays in 'review' state until PR merged/closed

**Test Strategy:**

Tests use FakeAgentDriver and FakeGitHost exclusively - no real Claude or GitHub calls:

1. Unit tests for ReviewStage:
   - Round with findings: FakeAgentDriver returns fixture with findings → GitHub review created with correct format → fix run triggered
   - Round with no findings: fixture returns empty findings → review stage completes without posting review
   - Max rounds limit: 3 rounds all with findings → review stage completes after round 3
   - Decision storage: each judgment stored in Postgres with correct decision type and reason
   - Rejected findings passed to next round: fixture includes previous decisions in prompt context

2. Unit tests for FakeGitHost review operations:
   - createReview records options with correct structure
   - resolveReviewThread records thread ID
   - getReviewComments returns configured responses

3. Integration tests in packages/engine/src/__tests__/integration/review-stage.test.ts:
   - Full review flow: PR created → 2 rounds with decreasing findings → clean round → done
   - Fix verification: findings fixed → checks run → commit pushed
   - Decision persistence: rejected findings not raised in subsequent rounds
   - Human thread handling: threads marked as rejected by human stay open

4. Database tests:
   - review_rounds table stores round number, findings count, review URL
   - review_decisions table stores finding details, judgment, reason
   - Query for rejected decisions returns only false_positive and intended

5. Fixture files needed:
   - fixtures/review-findings.json: agent output with 3 findings
   - fixtures/review-clean.json: agent output with 0 findings
   - fixtures/fix-decisions.json: agent output with judgment decisions

Run with: pnpm test --filter engine -- review-stage
