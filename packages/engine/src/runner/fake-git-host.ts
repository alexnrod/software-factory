import type { CreatePROptions, FailedCheck, GitHost, PR } from './git-host.js';

/** Records every call; tests change a PR's state or checks by editing the object in `prs`. */
export class FakeGitHost implements GitHost {
  calls: Array<{ method: keyof GitHost; args: unknown[] }> = [];
  prs: Array<PR & { owner: string; repo: string }> = [];
  /** Log per check name, returned by getCheckLog. */
  checkLogs: Record<string, string> = {};

  push(worktreePath: string, branch: string): Promise<void> {
    this.calls.push({ method: 'push', args: [worktreePath, branch] });
    return Promise.resolve();
  }

  createPR(options: CreatePROptions): Promise<PR> {
    this.calls.push({ method: 'createPR', args: [options] });
    const { owner, repo, head } = options;
    const number = this.prs.length + 1;
    const pr: PR & { owner: string; repo: string } = {
      owner,
      repo,
      number,
      url: `https://github.com/${owner}/${repo}/pull/${String(number)}`,
      branch: head,
      state: 'open',
      checksStatus: 'pending',
      failedChecks: [],
    };
    this.prs.push(pr);
    return Promise.resolve(pr);
  }

  getPR(owner: string, repo: string, number: number): Promise<PR> {
    this.calls.push({ method: 'getPR', args: [owner, repo, number] });
    const pr = this.prs.find((p) => p.owner === owner && p.repo === repo && p.number === number);
    return pr ? Promise.resolve(pr) : Promise.reject(new Error(`no PR ${owner}/${repo}#${String(number)}`));
  }

  getPRByBranch(owner: string, repo: string, branch: string): Promise<PR | null> {
    this.calls.push({ method: 'getPRByBranch', args: [owner, repo, branch] });
    return Promise.resolve(this.prs.findLast((p) => p.owner === owner && p.repo === repo && p.branch === branch) ?? null);
  }

  getCheckLog(owner: string, repo: string, check: FailedCheck): Promise<string> {
    this.calls.push({ method: 'getCheckLog', args: [owner, repo, check] });
    return Promise.resolve(this.checkLogs[check.name] ?? '');
  }
}
