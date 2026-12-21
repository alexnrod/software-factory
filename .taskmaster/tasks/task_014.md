# Task ID: 14

**Title:** Create Git host interface and implementations

**Status:** done

**Dependencies:** 9 ✓

**Priority:** high

**Description:** Define Git host interface for push and PR operations. Implement real version using git/gh CLI and fake version that records calls for testing.

**Details:**

1. Create packages/engine/src/runner/git-host.ts with interface
2. Implement RealGitHost using git push and gh pr create/view
3. Implement FakeGitHost that records all calls and allows setting responses
4. PRs include task ID in body, branch name follows factory/<task-id>-<slug> pattern

```typescript
// packages/engine/src/runner/git-host.ts
export interface GitHost {
  push(worktreePath: string, branch: string): Promise<void>;
  createPR(options: CreatePROptions): Promise<PR>;
  getPR(owner: string, repo: string, number: number): Promise<PR>;
  getPRByBranch(owner: string, repo: string, branch: string): Promise<PR | null>;
}

export interface CreatePROptions {
  owner: string;
  repo: string;
  head: string;
  base: string;
  title: string;
  body: string;
}

// packages/engine/src/runner/fake-git-host.ts
export class FakeGitHost implements GitHost {
  public calls: Array<{ method: string; args: unknown[] }> = [];
  public prResponses: Map<string, PR> = new Map();
  
  async push(worktreePath: string, branch: string): Promise<void> {
    this.calls.push({ method: 'push', args: [worktreePath, branch] });
  }
  // ...
}
```

**Test Strategy:**

Unit tests: FakeGitHost records all calls correctly, returns configured responses. Integration tests: push/PR flow stores correct call sequence. Real implementation tested only via manual smoke script.
