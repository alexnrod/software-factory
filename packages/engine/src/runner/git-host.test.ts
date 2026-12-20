import { describe, expect, it } from 'vitest';
import { FakeGitHost } from './fake-git-host.js';
import { splitRepo, toPR, type GhPR } from './git-host.js';

const gh = (statusCheckRollup: GhPR['statusCheckRollup'], state: GhPR['state'] = 'OPEN'): GhPR => ({
  number: 7,
  url: 'https://github.com/o/r/pull/7',
  headRefName: 'factory/7-x',
  state,
  statusCheckRollup,
});
const run = (status: string, conclusion = '') => ({ status, conclusion });

describe('toPR', () => {
  it('maps gh fields and lowercases the state', () => {
    expect(toPR(gh([run('COMPLETED', 'SUCCESS')], 'MERGED'))).toEqual({
      number: 7,
      url: 'https://github.com/o/r/pull/7',
      branch: 'factory/7-x',
      state: 'merged',
      checksStatus: 'passed',
      failedChecks: [],
    });
  });

  it('lists failed check runs and commit statuses with their details url', () => {
    const pr = toPR(gh([
      { status: 'COMPLETED', conclusion: 'FAILURE', name: 'build', detailsUrl: 'https://github.com/o/r/actions/runs/1/job/2' },
      { status: 'COMPLETED', conclusion: 'SUCCESS', name: 'lint', detailsUrl: 'https://x/lint' },
      { state: 'ERROR', context: 'ci/legacy', targetUrl: 'https://ci/3' },
    ]));
    expect(pr.failedChecks).toEqual([
      { name: 'build', url: 'https://github.com/o/r/actions/runs/1/job/2' },
      { name: 'ci/legacy', url: 'https://ci/3' },
    ]);
  });

  it.each([
    ['no checks yet', null, 'pending'],
    ['an empty rollup', [], 'pending'],
    ['a running check run', [run('COMPLETED', 'SUCCESS'), run('IN_PROGRESS')], 'pending'],
    ['a pending commit status', [{ state: 'PENDING' }], 'pending'],
    ['skipped and neutral runs', [run('COMPLETED', 'SKIPPED'), run('COMPLETED', 'NEUTRAL')], 'passed'],
    ['a successful commit status', [{ state: 'SUCCESS' }], 'passed'],
    ['a failed run while another still runs', [run('COMPLETED', 'FAILURE'), run('QUEUED')], 'failed'],
    ['a timed-out run', [run('COMPLETED', 'TIMED_OUT')], 'failed'],
    ['an errored commit status', [{ state: 'ERROR' }], 'failed'],
  ])('reports %s as %s', (_name, rollup, expected) => {
    expect(toPR(gh(rollup)).checksStatus).toBe(expected);
  });
});

describe('splitRepo', () => {
  it('splits owner/repo and rejects anything else', () => {
    expect(splitRepo('alexnrod/pet-diary')).toEqual(['alexnrod', 'pet-diary']);
    for (const bad of ['pet-diary', 'a/b/c', '/b', 'a/']) expect(() => splitRepo(bad)).toThrow('owner/repo');
  });
});

describe('FakeGitHost', () => {
  const options = { owner: 'o', repo: 'r', head: 'factory/1-a', base: 'main', title: 'A', body: 'Task #1' };

  it('records push and createPR in order and returns an open PR', async () => {
    const host = new FakeGitHost();
    await host.push('/wt/1', 'factory/1-a');
    const pr = await host.createPR(options);

    expect(pr).toMatchObject({ number: 1, url: 'https://github.com/o/r/pull/1', branch: 'factory/1-a', state: 'open' });
    expect(host.calls).toEqual([
      { method: 'push', args: ['/wt/1', 'factory/1-a'] },
      { method: 'createPR', args: [options] },
    ]);
  });

  it('returns PRs by number and branch, reflecting state set by the test', async () => {
    const host = new FakeGitHost();
    await host.createPR(options);
    const second = await host.createPR({ ...options, head: 'factory/2-b' });
    second.state = 'merged'; // the fake hands out the stored object

    expect((await host.getPR('o', 'r', 2)).state).toBe('merged');
    expect((await host.getPRByBranch('o', 'r', 'factory/1-a'))?.number).toBe(1);
    expect(await host.getPRByBranch('o', 'r', 'factory/9-none')).toBeNull();
    expect(await host.getPRByBranch('other', 'r', 'factory/1-a')).toBeNull();
    await expect(host.getPR('o', 'r', 3)).rejects.toThrow('no PR o/r#3');
  });
});
