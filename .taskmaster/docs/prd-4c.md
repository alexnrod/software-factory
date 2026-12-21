# PRD: Phase 4c, engine worker

Updated 21-12-2026. Extends `.taskmaster/docs/prd.md` and `.taskmaster/docs/prd-4b.md`; their stack, rules and ponytail section apply unchanged.

The API enqueues `run-task` jobs, but no program consumes them. Phase 4c adds the worker process that runs every stage end to end with the existing modules: `jobs/queue.ts`, `runner/task-runner.ts`, `runner/planning-stage.ts`, `runner/verify-loop.ts`, `runner/pr-manager.ts`, `runner/review-stage.ts`, `jobs/pr-watcher.ts`, `runner/worktree-manager.ts`, `runner/claude-agent-driver.ts` and `runner/git-host.ts`. Reuse them; change them only where this PRD says so.

## Pipeline

One job per agent stage. The worker processes one job at a time.

| Job stage | Worker does | Task ends in |
|---|---|---|
| `planning` | planning stage | `awaiting_approval`, or `failed` |
| `implementing` | task runner, then verify loop, then PR manager, then review stage | `review`, or `failed` |

- Approve enqueues the `implementing` job. Today `POST /api/tasks/:id/approve` moves the task to `implementing` and enqueues nothing.
- The PR watcher polls every `PR_POLL_SECONDS` (default 120) between jobs, never while a job runs.
- A stage that throws fails its run and moves the task to `failed` with the error as the exit reason. The worker keeps running.

## Worker entry point

- `packages/engine/src/worker/index.ts`, built to `dist/worker/index.js`, npm script `worker` in the engine package.
- Loads the repo root `.env` the same way as `api/index.ts`.
- Composes the real `ClaudeAgentDriver`, `RealGitHost`, worktree manager, queue and stages, then calls `processRuns`.
- The composition is a function that takes the driver and git host, so a test runs it with `FakeAgentDriver` and the fake git host against `factory_test`.
- Graceful shutdown on SIGTERM and SIGINT: stop taking jobs, let the running job finish, close the queue and the database.
- Startup check: if `CLAUDE_CODE_OAUTH_TOKEN` is missing, log one line saying so and exit with code 1.

## Configuration

All from the environment, defaults in code, documented in `docs/plan.md`.

| Variable | Default |
|---|---|
| `WORKTREE_DIR` | `~/.local/share/software-factory/worktrees` |
| `AGENT_TURN_LIMIT` | 200 |
| `AGENT_TIMEOUT_MINUTES` | 60 |
| `VERIFY_MAX_ATTEMPTS` | 3 |
| `PR_POLL_SECONDS` | 120 |

`CLAUDE_CODE_OAUTH_TOKEN` and `DATABASE_URL` keep their current meaning. `gh` uses the login of the user the worker runs as.

## Stale runs

- On startup, the worker marks every run still `running` whose `heartbeat_at` is older than 5 minutes as `failed` with exit reason `worker restarted`, and moves its task to `failed`.
- A task in `planning` or `implementing` with no queued job and no running run is left alone. Retry moves it through `failed`.

## Always on

- `scripts/install-launchd.sh` installs a second agent `local.software-factory-worker` next to the API agent, with the same shape: `/usr/local/bin/node`, repo root as working directory, `RunAtLoad`, `KeepAlive`, `ThrottleInterval` 10, log `~/Library/Logs/software-factory-worker.log`.
- The script's PATH for the worker includes `/usr/local/bin` and `/opt/homebrew/bin`, so `claude`, `gh` and `git` resolve under launchd.

## Visibility

- The worker logs one line per job start and end: task display ID, stage, run ID, outcome, duration.
- `GET /api/health` returns `{ api: "ok", worker: { lastHeartbeatAt } }`. The worker writes a heartbeat row every 30 seconds to a one-row table `worker_heartbeat` (migration). The UI header shows "Worker offline" when the heartbeat is older than 2 minutes.

## Out of scope

- Several jobs in parallel.
- Research tasks that end after planning.
- Epic planning.

## Done when

- `npm run typecheck && npm run lint && npm test` pass.
- An integration test drives one task from `planning` through approve to `review` with the fakes, through the real queue and worker composition.
- `npm run build` produces `dist/worker/index.js`.
