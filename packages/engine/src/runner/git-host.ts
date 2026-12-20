import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

export interface PR {
  number: number;
  url: string;
  branch: string;
  state: 'open' | 'merged' | 'closed';
  checksStatus: 'pending' | 'passed' | 'failed';
  failedChecks: FailedCheck[];
}

/** A failed check run or commit status; the url is the run's details page and is unique per run. */
export interface FailedCheck {
  name: string;
  url: string;
}

export interface CreatePROptions {
  owner: string;
  repo: string;
  head: string;
  base: string;
  title: string;
  body: string;
}

export interface GitHost {
  push(worktreePath: string, branch: string): Promise<void>;
  createPR(options: CreatePROptions): Promise<PR>;
  getPR(owner: string, repo: string, number: number): Promise<PR>;
  getPRByBranch(owner: string, repo: string, branch: string): Promise<PR | null>;
  /** The failed log lines of a check; empty when the check is not a GitHub Actions job. */
  getCheckLog(owner: string, repo: string, check: FailedCheck): Promise<string>;
}

export function splitRepo(githubRepo: string): [owner: string, repo: string] {
  const [owner, repo, ...rest] = githubRepo.split('/');
  if (!owner || !repo || rest.length) throw new Error(`githubRepo must be owner/repo, got '${githubRepo}'`);
  return [owner, repo];
}

// One entry of `gh pr view --json statusCheckRollup`: a check run has status/conclusion, a commit status has state.
interface Check {
  status?: string;
  conclusion?: string;
  state?: string;
  name?: string;
  context?: string;
  detailsUrl?: string;
  targetUrl?: string;
}

export interface GhPR {
  number: number;
  url: string;
  headRefName: string;
  state: 'OPEN' | 'MERGED' | 'CLOSED';
  statusCheckRollup: Check[] | null;
}

const FAILED = new Set(['FAILURE', 'ERROR', 'CANCELLED', 'TIMED_OUT', 'ACTION_REQUIRED', 'STARTUP_FAILURE']);

export function toPR(gh: GhPR): PR {
  const checks = gh.statusCheckRollup ?? [];
  const results = checks.map((c) =>
    c.status && c.status !== 'COMPLETED' ? 'PENDING' : (c.conclusion ?? c.state ?? 'PENDING'),
  );
  const failedChecks = checks
    .filter((_c, i) => FAILED.has(results[i] ?? ''))
    .map((c) => ({ name: c.name ?? c.context ?? '', url: c.detailsUrl ?? c.targetUrl ?? '' }));
  let checksStatus: PR['checksStatus'] = 'passed';
  if (failedChecks.length) checksStatus = 'failed';
  // No checks yet usually means they have not registered, so never report that as green.
  else if (results.length === 0 || results.some((r) => r === 'PENDING' || r === 'EXPECTED')) checksStatus = 'pending';
  return {
    number: gh.number,
    url: gh.url,
    branch: gh.headRefName,
    state: gh.state.toLowerCase() as PR['state'],
    checksStatus,
    failedChecks,
  };
}

const FIELDS = 'number,url,headRefName,state,statusCheckRollup';

async function gh(args: string[]): Promise<string> {
  return (await run('gh', args)).stdout;
}

/** Uses the `gh` login of the engine host; arguments go through execFile, so titles cannot inject shell. */
export class RealGitHost implements GitHost {
  async push(worktreePath: string, branch: string): Promise<void> {
    await run('git', ['push', '--set-upstream', 'origin', branch], { cwd: worktreePath });
  }

  async createPR(o: CreatePROptions): Promise<PR> {
    const repo = `${o.owner}/${o.repo}`;
    const url = (
      await gh(['pr', 'create', '--repo', repo, '--head', o.head, '--base', o.base, '--title', o.title, '--body', o.body])
    ).trim();
    return toPR(JSON.parse(await gh(['pr', 'view', url, '--json', FIELDS])) as GhPR);
  }

  async getPR(owner: string, repo: string, number: number): Promise<PR> {
    const out = await gh(['pr', 'view', String(number), '--repo', `${owner}/${repo}`, '--json', FIELDS]);
    return toPR(JSON.parse(out) as GhPR);
  }

  async getPRByBranch(owner: string, repo: string, branch: string): Promise<PR | null> {
    const out = await gh(['pr', 'list', '--repo', `${owner}/${repo}`, '--head', branch, '--state', 'all', '--limit', '1', '--json', FIELDS]);
    const [pr] = JSON.parse(out) as GhPR[];
    return pr ? toPR(pr) : null;
  }

  async getCheckLog(owner: string, repo: string, check: FailedCheck): Promise<string> {
    const job = /\/actions\/runs\/\d+\/job\/(\d+)/.exec(check.url)?.[1];
    if (!job) return '';
    return gh(['run', 'view', '--job', job, '--log-failed', '--repo', `${owner}/${repo}`]);
  }
}
