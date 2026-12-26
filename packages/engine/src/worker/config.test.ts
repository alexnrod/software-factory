import { homedir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadWorkerConfig } from './config.js';

describe('loadWorkerConfig', () => {
  it('uses the defaults', () => {
    expect(loadWorkerConfig({})).toEqual({
      worktreeDir: path.join(homedir(), '.local/share/software-factory/worktrees'),
      attachmentsDir: path.join(homedir(), '.local/share/software-factory/attachments'),
      turnLimit: 200,
      timeoutMs: 3_600_000,
      verifyMaxAttempts: 3,
      prPollMs: 120_000,
    });
  });

  it('reads overrides', () => {
    const env = { WORKTREE_DIR: '/srv/wt', ATTACHMENTS_DIR: '/srv/att', AGENT_TURN_LIMIT: '10', AGENT_TIMEOUT_MINUTES: '5', VERIFY_MAX_ATTEMPTS: '1', PR_POLL_SECONDS: '30' };
    expect(loadWorkerConfig(env)).toEqual({ worktreeDir: '/srv/wt', attachmentsDir: '/srv/att', turnLimit: 10, timeoutMs: 300_000, verifyMaxAttempts: 1, prPollMs: 30_000 });
  });

  it('expands ~ to the home directory', () => {
    expect(loadWorkerConfig({ WORKTREE_DIR: '~/wt' }).worktreeDir).toBe(path.join(homedir(), 'wt'));
    expect(loadWorkerConfig({ WORKTREE_DIR: '~' }).worktreeDir).toBe(homedir());
  });

  it('rejects an invalid number with the variable name', () => {
    expect(() => loadWorkerConfig({ AGENT_TURN_LIMIT: 'abc' })).toThrow('AGENT_TURN_LIMIT');
    expect(() => loadWorkerConfig({ PR_POLL_SECONDS: '0' })).toThrow('PR_POLL_SECONDS');
    expect(() => loadWorkerConfig({ VERIFY_MAX_ATTEMPTS: '1.5' })).toThrow('VERIFY_MAX_ATTEMPTS');
  });
});
