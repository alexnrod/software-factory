import { fileURLToPath } from 'node:url';
import { createDb, DEFAULT_DATABASE_URL } from '../db/connection.js';
import { createRunRepository } from '../db/repositories/run-repository.js';
import { createPRWatcher } from '../jobs/pr-watcher.js';
import { createJobQueue } from '../jobs/queue.js';
import { ClaudeAgentDriver } from '../runner/claude-agent-driver.js';
import { RealGitHost } from '../runner/git-host.js';
import { errorMessage } from '../runner/task-runner.js';
import { createWorktreeManager } from '../runner/worktree-manager.js';
import { loadWorkerConfig } from './config.js';
import { withPRPolling } from './pr-polling.js';
import { createWorker } from './worker.js';

try {
  // The repo root .env; npm --workspace runs this from packages/engine.
  process.loadEnvFile(fileURLToPath(new URL('../../../../.env', import.meta.url)));
} catch {
  // No .env file: settings come from the environment or the defaults.
}

if (!process.env.CLAUDE_CODE_OAUTH_TOKEN) {
  console.error('worker: CLAUDE_CODE_OAUTH_TOKEN is not set; create one with `claude setup-token`');
  process.exit(1);
}

const config = loadWorkerConfig();
const agent = new ClaudeAgentDriver();
const gitHost = new RealGitHost();
const db = createDb();
const runs = createRunRepository(db);

for (const run of await runs.failStale()) console.log(`T-${String(run.taskId)} ${run.stage} run ${String(run.id)} failed: worker restarted`);

const beat = () => {
  runs.workerBeat().catch((err: unknown) => {
    console.error('worker heartbeat:', errorMessage(err));
  });
};
beat();
const heartbeat = setInterval(beat, 30_000);

const { turnLimit, timeoutMs } = config;
const watcher = createPRWatcher(db, { gitHost, agent, worktrees: createWorktreeManager(config.worktreeDir), turnLimit, timeoutMs });
const polling = withPRPolling(createWorker(db, { agent, gitHost, config }), () => watcher.checkPRs(), config.prPollMs);
const queue = await createJobQueue(db, process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL);
await queue.processRuns(polling.handler);
console.log('worker: waiting for jobs');

async function shutdown(): Promise<void> {
  console.log('worker: stopping after the running job');
  await polling.stop();
  clearInterval(heartbeat);
  await queue.stop();
  await db.$client.end();
}
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => void shutdown());
