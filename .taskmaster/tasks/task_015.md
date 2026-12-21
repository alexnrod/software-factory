# Task ID: 15

**Title:** Implement PR creation and watcher

**Status:** done

**Dependencies:** 13 ✓, 14 ✓

**Priority:** high

**Description:** After successful verification, push branch and create PR. Implement PR watcher that polls check status, attempts one fix per failed check, and transitions task on merge/close.

**Details:**

1. Create packages/engine/src/runner/pr-manager.ts
2. After verify success: push branch, create PR with task link in body
3. Create packages/engine/src/jobs/pr-watcher.ts as periodic job
4. Poll PR checks status using GitHost
5. On failed check: resume agent with failure output, one attempt per check
6. On PR merged: task to 'done', remove worktree
7. On PR closed: task to 'rejected', remove worktree

```typescript
// packages/engine/src/runner/pr-manager.ts
export class PRManager {
  async createPR(task: Task, project: Project, worktreePath: string): Promise<PR> {
    const branch = this.worktrees.getBranchName(task);
    await this.gitHost.push(worktreePath, branch);
    
    return this.gitHost.createPR({
      owner: project.githubRepo.split('/')[0],
      repo: project.githubRepo.split('/')[1],
      head: branch,
      base: project.defaultBranch,
      title: task.title,
      body: `Implements task #${task.id}\n\n${task.description}`,
    });
  }
}

// packages/engine/src/jobs/pr-watcher.ts
export class PRWatcher {
  async checkPRs(): Promise<void> {
    const tasksInReview = await this.tasks.findByStatus('review');
    for (const task of tasksInReview) {
      const pr = await this.gitHost.getPRByBranch(...);
      if (pr.state === 'merged') { /* task to done, cleanup */ }
      else if (pr.state === 'closed') { /* task to rejected */ }
      else if (pr.checksStatus === 'failed') { /* attempt fix */ }
    }
  }
}
```

**Test Strategy:**

Tests with FakeGitHost: successful flow creates PR, merged PR transitions to done and removes worktree, closed PR transitions to rejected, failed check triggers agent resume. Verify all state transitions.
