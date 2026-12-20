# PRD: software factory, bootstrap

Updated 20-12-2026.

The software factory is a backlog of tasks that Claude Code plans, implements and verifies, ending in a pull request. Architecture and decisions are in `docs/plan.md`; this PRD scopes what an unattended agent loop builds: Phases 0–4. Phases 5 (always-on operation) and 6 (pet-diary onboarding) are done with Alex and are out of scope.

## Stack

- Node 22, TypeScript in strict mode, npm workspaces with two packages: `packages/engine` and `packages/web`.
- Engine: Fastify, Drizzle ORM with migrations, `pg-boss` for jobs, `commander` for the CLI.
- Web: React, Vite, installable web app (manifest and service worker).
- Postgres 19 from `compose.yaml`, image tag pinned, bound to `127.0.0.1:54329`. Databases `factory` and `factory_test`.
- Vitest for tests, ESLint, `tsc --noEmit`.
- Root scripts: `npm run typecheck`, `npm run lint`, `npm test`, `npm run db:migrate`. Alex starts Postgres with `docker compose up -d`; agents never run docker.
- npm, not pnpm: pnpm 12 cannot take its store lock inside the agent sandbox. `.npmrc` keeps npm's cache in the repo (`.npm-cache`, git-ignored). Where a task says pnpm, use the npm equivalent.

## Rules for every task

- A task is done only when `npm run typecheck && npm run lint && npm test` pass.
- Tests never call Claude, GitHub or the network. The agent driver and the Git host are interfaces with a real implementation and a fake; tests use the fakes.
- Git operations are tested against temporary repositories with a local bare repository as remote.
- No real agent run, `gh` call or `git push` happens during the build. A manual smoke script exercises the real implementations and is run only by Alex.
- Code stays inside this repository. Nothing reads or writes other repositories, including pet-diary.
- `docs/plan.md` is updated when a decision changes.

## Ponytail

[ponytail](https://github.com/DietrichGebert/ponytail) (MIT, version 5.4.0) is the coding practice for this repository and for every task the factory runs.

- Building the factory: every change follows the `ponytail` skill at level `full`: the smallest complete change, no unrequested abstractions, a test for non-trivial logic.
- Running tasks: the planning and implementation prompts tell the agent to apply the `ponytail` skill. The review stage uses `ponytail-review`. Prompt templates live in `packages/engine/prompts/` as Markdown files.
- The factory relies on ponytail being installed as a Claude Code plugin in the target project; a project without it fails the readiness check with a clear message.
- `ponytail-task-to-pr` itself is not invoked: it waits for a user's go and runs everything in one session. The factory implements its stages natively and reuses its review-loop rules.

## Domain

| Term | Meaning |
|---|---|
| Project | A target repository: name, local clone path, GitHub `owner/repo`, default branch, check commands |
| Task | Unit of work in the backlog: title, description, priority, state, attempt count |
| Run | One agent session for a task in one stage: status, timestamps, cost, tokens, exit reason |
| Run event | One streamed agent event, stored in order |
| Approval | A human decision on a task: approve or reject, comment, timestamp |
| Review round | One reviewer run on a PR: round number, findings per severity, review URL |
| Decision | A rejected review finding with its reason, kept per task and passed to later reviewers |

Task states: `backlog → planning → awaiting_approval → implementing → verifying → reviewing → review → done`, plus `failed` and `rejected`. Only an approval moves a task from `awaiting_approval` to `implementing`.

## Phase 0: skeleton

- Workspace layout, compose file, root scripts, ESLint and Vitest config.
- Drizzle schema and first migration for projects, tasks, runs, run events and approvals.
- Task state machine as a pure module that rejects invalid transitions.
- CLI: `factory project add`, `factory task add`, `factory task list`, `factory task show`.
- Acceptance: with Postgres up and migrated, the CLI adds a project and a task and lists the backlog; state machine tests cover every valid and invalid transition.

## Phase 1: runner

- Job queue on `pg-boss`; one worker, concurrency 1, heartbeat on the running run.
- Worktree manager: creates `<worktree base>/<repo>/<task-id>` from the project's clone on branch `factory/<task-id>-<slug>` and removes it on cleanup. The base directory is configurable.
- Agent driver interface. The real driver spawns `claude -p <prompt> --output-format stream-json --verbose` in the worktree with a turn limit and a wall-clock timeout, reads `CLAUDE_CODE_OAUTH_TOKEN` from the environment, and parses the stream into run events. The fake driver replays a recorded stream from a fixture.
- Every event is stored in `run_events`; cost and tokens from the result event are stored on the run.
- Acceptance: with the fake driver, a queued task produces a commit on its branch in a temporary repository and a complete run record; a timeout marks the run failed.

## Phase 2: verify loop and pull request

- After the implementation run, the runner executes the project's check commands in the worktree.
- On failure, the check output goes back to the same agent session (`--resume`), at most 3 attempts; then the task becomes `failed`.
- Git host interface. The real implementation uses `git push` and `gh pr create`/`gh pr view`; the fake records calls.
- On success: push the branch, open the PR with the task linked in the body, move the task to `review`.
- Review stage after the PR opens, modelled on ponytail's `ponytail-task-to-pr` step 4 (see "Ponytail"): each round starts a fresh agent run that applies the `ponytail-review` skill and posts one GitHub review with inline comments; a fix run judges every open item (real issue, false positive, intended), fixes, answers and resolves threads; rejected findings go into a per-task decisions list stored in Postgres and passed to the next reviewer. Done when a round reports no findings; maximum rounds configurable per project, default 3. Human threads that were rejected get an answer and stay open.
- PR watcher: polls PR checks and state. One fix attempt per failed check run. Merged PR moves the task to `done` and removes the worktree; closed PR moves it to `rejected`.
- Acceptance: tests with fakes cover a passing task, a task that passes on the second attempt, a task that fails after 3 attempts, a review round with findings followed by a clean round, the round limit, a merged PR and a closed PR.

## Phase 3: planning stage

- A planning run precedes implementation. The agent reads the repository and writes a plan and a readiness assessment, stored on the task.
- The task moves to `awaiting_approval`. Approve moves it to `implementing`; reject with a comment moves it back to `backlog`.
- CLI: `factory task approve`, `factory task reject --comment`.
- Acceptance: no implementation run can start for a task without an approval; tests cover approve and reject paths.

## Phase 4: API and phone client

- REST API on Fastify for projects, tasks, runs, run events and approvals. Bound to `127.0.0.1`; host and port configurable.
- Server-Sent Events endpoint fed by Postgres `LISTEN/NOTIFY` on task and run changes.
- Web client served by the API:
  - Board with columns Backlog, Planning, Awaiting approval, Implementing, Review, Done, Failed.
  - Task detail: description, plan, approvals, runs with live event log, PR link, cost.
  - Actions: new task, approve, reject with comment, retry a failed task.
  - Layout designed for a phone screen first.
- Web push notifications for "plan ready", "PR ready" and "failed". VAPID keys come from the environment.
- Acceptance: API tests cover every endpoint against `factory_test`; web component tests cover board, task detail and actions; `npm run build` produces the client the API serves.

## Out of scope

- launchd agent, sleep settings, backups, watchdog (Phase 5).
- Onboarding pet-diary and its `factory.yaml` (Phase 6).
- Authentication: the network layer restricts access.
- Running more than one task at a time.
