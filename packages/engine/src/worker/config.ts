import { homedir } from 'node:os';
import path from 'node:path';
import { attachmentsDirFromEnv } from '../attachments.js';

export type WorkerConfig = ReturnType<typeof loadWorkerConfig>;

function positiveInt(env: NodeJS.ProcessEnv, name: string, fallback: number) {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) throw new Error(`${name} must be a positive integer, got "${raw}"`);
  return value;
}

/** Worker settings from the environment, with the defaults from prd-4c. */
export function loadWorkerConfig(env = process.env) {
  const dir = env.WORKTREE_DIR || '~/.local/share/software-factory/worktrees';
  return {
    worktreeDir: dir === '~' || dir.startsWith('~/') ? path.join(homedir(), dir.slice(1)) : dir,
    attachmentsDir: attachmentsDirFromEnv(env),
    turnLimit: positiveInt(env, 'AGENT_TURN_LIMIT', 200),
    timeoutMs: positiveInt(env, 'AGENT_TIMEOUT_MINUTES', 60) * 60_000,
    verifyMaxAttempts: positiveInt(env, 'VERIFY_MAX_ATTEMPTS', 3),
    prPollMs: positiveInt(env, 'PR_POLL_SECONDS', 120) * 1000,
  };
}
