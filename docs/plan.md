# Plan

Updated 21-12-2026.

## Decisions

| Topic | Decision |
|---|---|
| Language | TypeScript |
| Database | Postgres only |
| Hosting | Engine and runner on the laptop, laptop always on |
| Client | Web app, laptop first, usable on the phone; design in `docs/design/ui.html` |
| Local URL | `https://localhost:3000` or `https://factory.maclocal.localtest.me:3000`; one mkcert leaf for both names, `127.0.0.1` and `::1`; `TLS_CERT_FILE` and `TLS_KEY_FILE` in the repo root `.env`. The router's DNS rebind protection can drop the `localtest.me` answer: pin it in `/etc/hosts` or use `localhost`. |
| Always on | launchd agents `local.software-factory` (API) and `local.software-factory-worker` from `scripts/install-launchd.sh`; logs `~/Library/Logs/software-factory.log` and `~/Library/Logs/software-factory-worker.log` |
| Agent | Claude Code with the Claude subscription; the worker reads `CLAUDE_CODE_OAUTH_TOKEN` (`claude setup-token`) from the repo root `.env`, mode 600 |
| First project | `alexnrod/pet-diary`, project 1, registered with `factory project add`; the UI has no project form |
| Steering | Approvals and PR review; no conversation with an agent mid-run |
| Worktrees | One worktree per task under a configurable base directory |
| Coding practice | [ponytail](https://github.com/DietrichGebert/ponytail) 5.4.0, for this repo and for every task the factory runs |
| Bootstrap | Task Master 0.43.1 loop builds Phases 0–4 from `.taskmaster/docs/prd.md` |

## Ponytail

- This repo enables the `ponytail@ponytail` plugin at project scope; the bootstrap loop's sessions load it.
- Planning and implementation prompts apply the `ponytail` skill.
- The review stage reuses `ponytail-task-to-pr` step 4: fresh reviewer run with `ponytail-review`, one GitHub review per round, a fix run that fixes, answers and resolves, a decisions list for rejected findings. Default 3 rounds. The agents post the review and resolve threads with `gh`; each run ends with JSON (findings, or one decision per thread) that the factory stores. After a fix run the factory runs the project checks and pushes; a failing check fails the task.
- `ponytail-task-to-pr` is not invoked directly. It waits for a user's go and runs in one session; the factory runs its stages as separate runs.
- Target projects need the ponytail plugin enabled; the readiness check enforces it. pet-diary already has it.
- The readiness check reads the committed `.claude/settings.json` in the task's worktree before every agent run; without `"enabledPlugins": {"ponytail@ponytail": true}` the run and the task fail with the fix in the exit reason.
- Prompt templates in `packages/engine/prompts/` use plain `{{key}}` placeholders; callers format lists (review decisions, findings) as Markdown.

SuperPlane (github.com/superplanehq/superplane) was evaluated as a base. It covers the same flow but needs Postgres, RabbitMQ, a Go server, a Fleet Manager and Docker runners, and its factory feature is experimental. We reuse its ideas: stages per task, a verify loop that returns failures to the agent, the work-order lifecycle and a factory YAML per project.

## Connectivity

| From | To | For |
|---|---|---|
| Phone | Engine API and UI on the laptop, HTTPS | Backlog, runs, approvals |
| Engine, runner | Postgres | State and job queue |
| Runner | GitHub | git push, PRs, check results |
| Runner | Anthropic API | Claude Code |

## Components

| Component | Role |
|---|---|
| Postgres | Backlog, task states, runs, run events, approvals, job table |
| API server (Fastify) | REST for tasks, runs and approvals; Server-Sent Events fed by `LISTEN/NOTIFY` |
| Job queue (`pg-boss`) | Claims jobs with `FOR UPDATE SKIP LOCKED`, retries, concurrency limit |
| Runner | Worktree per task, Claude Code headless (`claude -p`, stream-json), verify loop, PR |
| Phone client (React, Vite) | Board, task detail, live run log, approve/reject/retry, new task, push notifications |
| launchd agent | Starts the engine at login, restarts it on crash |
| Backup | Nightly `pg_dump` |

## Runner

1. Claim the next job; heartbeat while it runs.
2. Create the worktree `<worktree base>/<repo>/<task-id>` on branch `factory/<task-id>-<slug>`.
3. Run Claude Code with the task prompt, an allowed-tools list, a turn limit and a time limit; login through `CLAUDE_CODE_OAUTH_TOKEN`.
4. Store every stream event in `run_events`; record cost and tokens per run. Cost is Claude Code's `total_cost_usd`, an estimate at API prices; the subscription is not billed per run. Tokens are input, output, cache creation and cache read tokens summed. A task's totals sum its runs.
5. Run the project's checks; on failure, send the output to the same session, at most 3 attempts.
6. Commit, push, open the PR with `gh`.
7. Run review rounds (see Ponytail), then move the task to `review`; remove the worktree after merge or close.

## pet-diary

- Local checks: `npm run typecheck`, `npm run lint`, `npm test`.
- PR checks: GitHub Actions `android-build.yml` and `android-apk.yml`.
- The agent never runs Jest; the runner runs it in the verify step. pet-diary's CLAUDE.md gets a line that allows this.
- Agents follow the repo's own rules: `CONTEXT.md` terms, ADRs in `docs/adr/`, Expo v58 docs, docs updated with the change.
- The backlog today is `docs/backlog.html` plus the Now/Later choices on its artifact page. The "Now" items are imported into the factory.

## Phases

### Phase 0: skeleton

- TypeScript, npm workspaces, Fastify, Drizzle, `pg-boss`; Postgres 19 from `compose.yaml`, started by Alex, never by agents.
- Tables: `projects`, `tasks`, `runs`, `run_events`, `approvals`.
- Task states: `backlog → planning → awaiting_approval → implementing → verifying → reviewing → review → done`, plus `failed` and `rejected`.
- CLI: `npm run build`, then `npx factory project add`, `task add`, `task list`, `task show`. `.env` at the working directory is loaded for `DATABASE_URL`.
- Tests run one file at a time (`--no-file-parallelism`), because DB test files share `factory_test`.
- Done when a CLI creates a task and lists the backlog.

### Phase 1: runner

- One job at a time.
- Steps 1–4 of the runner.
- A run starts only when the task is already in the run's stage. A failed run moves the task to `failed`; a successful implementing run moves it to `verifying`; a successful planning run leaves it in `planning` for the planning stage to store the plan. Implementing reuses the worktree that planning created.
- Done when a hand-written pet-diary task ends as a commit on its branch and the session is stored in Postgres.

### Phase 2: verify loop and PR

- Steps 5–6 of the runner.
- Verify: each attempt runs the checks (a check gets the agent's time limit); a failure resumes the session as a `verifying` run with the failing command and the tail of its output. Passing checks move the task to `reviewing`, because review rounds come before `review`. Three failed attempts or a failed resume move it to `failed`.
- Watch the GitHub Actions checks on the PR; one fix attempt per failed check name (`runs.check_name`), resuming the newest implementing or verifying session with the check's failed log, then pushing. A check that fails again stays for the human.
- The PR watcher polls tasks in `review` between jobs of the one worker, so agent runs stay one at a time.
- Merged PR → `done`; closed PR → `rejected`.
- Done when a pet-diary task ends as a green PR without manual input.

### Phase 3: planning stage

- A planning run writes a plan and a readiness assessment, stored on the task.
- The agent ends its last message with JSON `{plan, status, reasons}`; status is `ready` or `needs_info`, reasons is a list of strings, stored as `readiness_status` and `readiness_reasons`. The plan and `awaiting_approval` are stored in one transaction. Output without a valid plan, status or reasons fails the run and the task. Both statuses go to `awaiting_approval`; the human decides.
- Approve the plan, or edit the task and plan again. Only approved tasks reach implementing.
- Done when no implementation run starts without an approval.

### Phase 4: API and phone client

- REST and Server-Sent Events.
- REST under `/api` (`packages/engine/src/api/server.ts`), started with `npm start --workspace=engine` after a build; `HOST` and `PORT` default to `127.0.0.1:3000`. Errors reply `{ error }` with 400, 404 or 409. No CORS: the API serves the web client itself.
- `GET /api/events` streams Server-Sent Events. Triggers on `tasks`, `runs` and `run_events` NOTIFY channel `factory_changes` with `{table, op, id, status, taskId, runId}`; the client refetches the row. `run_events` is included for the live run log.
- Web client in `packages/web`: React 19, Vite 8, vite-plugin-pwa (`generateSW`, manifest, app-shell precache; `/api` is never cached). `npm run dev --workspace=web` proxies `/api` to `127.0.0.1:3000`; `npm run build` emits `packages/web/dist`, which the API serves at `/` (`api/web.ts`; other GETs outside `/api/` get `index.html`).
- Board, task detail with plan, run log, PR link and cost; approve, reject, retry; new task.
- Favicon `packages/web/public/favicon.svg`: the four stage bars of the logo.
- Attachments: HTML files on a task or epic, e.g. Claude Design exports for a redesign. Stored on disk under `ATTACHMENTS_DIR` (default `~/.local/share/software-factory/attachments`) as `<task|epic>/<id>/<name>`, no table. API: `GET`, `PUT` (body is the file, `Content-Type: text/html`, 20 MiB), `GET /:name` and `DELETE /:name` under `/api/tasks/:id/attachments` and `/api/epics/:id/attachments`. Names are one segment ending in `.html` or `.htm`. A file is served with `Content-Security-Policy: sandbox`, so its scripts run in their own origin and cannot call the API. The task detail and epic pane list them with Attach HTML and Remove; a file opens in a new tab. Planning and implementing runs append the absolute paths of the task's and its epic's files to the prompt and pass their folders to `claude --add-dir`.
- Web shell (Phase 4b): routes as in the design, `#/` overview, `#/task/<id>`, `#/board[/<id>]`, `#/epics[/<id>]`. Theme in `localStorage` key `millrace-theme`, applied as `data-theme` on `<html>`. The old board and detail render inside the shell until tasks 37–40 replace them. Overview (`#/`, `#/task/<id>`): groups Needs you, Running now (clock from the newest run's start, latest `tool_use` event), Backlog by priority, Recently done (`done`, `rejected`); on screens from 900 px the first task that needs you (else running, else any) shows in the detail pane without changing the URL. A rejected task's rail marks Merge as stopped, because `rejected` means a closed PR.
- Live connection (`packages/web/src/live.ts`): one shared `EventSource` for the whole app, opened by the first subscriber and closed after the last. Each error while the browser retries counts as one try; after 5 tries, or when the browser gives up, the stream closes and the app is offline. A banner shows the try count or the offline state with a reconnect button, which opens a new stream and starts the count over. Approve, reject and retry are disabled while offline. Every (re)connect makes each view reload.
- Board columns: `verifying` and `reviewing` show under Implementing, `rejected` under Done, each with a status tag. The board refetches tasks and projects on every `tasks` change event and on SSE (re)connect. A card links to `#/task/<id>`.
- Task detail at `#/task/<id>` and in the board drawer, per the design: header, stage bar (a failed task stops at its last run's stage), failure and ready-to-merge callouts, plan and description rendered as Markdown (`components/Markdown.tsx`, react-markdown with remark-gfm; raw HTML shows as text) with an Expand button that opens a wide reader dialog (Esc closes only the reader), readiness box, approvals, review rounds (decision notes only for declined findings), runs with their event log (running runs open by default), totals from the task describe, and the decision bar while the task awaits approval. The header holds Open PR on GitHub (review), Retry task (failed) or Start planning (backlog); a PR chip shows for any task with a PR. It reloads on its task's and runs' change events and refetches a run's events on each of its `run_events` events. The review stage stores the PR URL in `tasks.pr_url` when it starts.
- Create dialog (`N`, the header button, an epic's Add task), per the design: a task posts `/api/tasks` and, with "Start planning right away", `/api/tasks/:id/start`, then opens `#/task/<id>`; an epic posts `/api/epics`, then one task per non-empty line of "First tasks" in order, then opens `#/epics/<id>`. The preview renders Markdown. When the second step fails, the error says the task or epic was already created. Ctrl+Enter submits.
- Filter bar on Overview and Board: search (title, description, `T-<id>`), project, epic (or "No epic"), state ("Needs you", "Running now" or one state), priority, and the count. Filter state lives in Overview's React state, so it survives switching between Overview and Board and resets on Epics or reload. `/` focuses the search.
- Actions: a "New task" form on the board; Approve and Reject (comment required) on a task awaiting approval; Retry on a failed task. Retry is `POST /api/tasks/:id/retry`, `failed → backlog`, the only exit from `failed`; the task then plans again from the start. Start is `POST /api/tasks/:id/start`, `backlog → planning`, and enqueues the planning job. Approve enqueues the implementing job; the API process holds a pg-boss instance that only sends jobs. Buttons are at least 44px tall. After an action the view updates from the task's change event.
- Push notifications for "plan ready", "PR ready" and "failed". Trigger `tasks_status_notify` (migration 0006) sends `{id, status}` on channel `task_status_changes` when the status changes; the API process listens and sends with `web-push` to every row in `push_subscriptions`, deleting subscriptions the push service answers with 404 or 410. `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` (optional `VAPID_SUBJECT`) turn it on; without them `GET /api/push/key` replies 404. Notifications are only sent while the API runs. The client subscribes from an "Enable notifications" button in the header; `public/push-sw.js` is imported into the generated service worker (`workbox.importScripts`), so `generateSW` stays. "PR ready" opens the PR, the others open the task.
- Done when a task goes from creation to an open PR using only the phone.

### Phase 4c: engine worker

- Configuration in `packages/engine/src/worker/config.ts`, from the environment; an invalid number stops the worker with the variable name.

| Variable | Default |
|---|---|
| `WORKTREE_DIR` | `~/.local/share/software-factory/worktrees`; `~` expands to the home directory |
| `AGENT_TURN_LIMIT` | 200 |
| `AGENT_TIMEOUT_MINUTES` | 60 |
| `VERIFY_MAX_ATTEMPTS` | 3 |
| `PR_POLL_SECONDS` | 120 |

- `worker/worker.ts` `createWorker(db, { agent, gitHost, config })` returns the `processRuns` handler. A stage that throws fails the job's run (cost and tokens kept) and the task; the handler does not rethrow, so the next job runs. One log line per job start and end.
- `worker/pr-polling.ts` `withPRPolling(handler, checkPRs, intervalMs)` wraps that handler: jobs and PR polls share one lock, a poll during a job is skipped, a job waits for a running poll.
- `runs.failStale()` runs once on worker startup: running runs with a heartbeat older than 5 minutes become failed (`worker restarted`) and their tasks move to failed; runs never claimed have no heartbeat and stay queued.
- `worker_heartbeat` holds one row (id 1). The worker calls `runs.workerBeat()` every 30 seconds; `GET /api/health` returns it as `worker.lastHeartbeatAt`, and the header shows "Worker offline" when it is missing or older than 2 minutes.
- `worker/index.ts` (`npm run worker --workspace engine`) exits 1 without `CLAUDE_CODE_OAUTH_TOKEN`, runs `failStale`, beats every 30 s, then `processRuns` with the PR-polling handler. SIGTERM/SIGINT stop polling, wait for a running poll, then `queue.stop()` waits for the running job (up to the job expiry, 4 h) before the database closes.
- `scripts/install-launchd.sh` also installs `local.software-factory-worker` with PATH `~/.local/bin:/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin`, so `claude`, `gh` and `git` resolve. launchd kills the worker 20 s after SIGTERM (`ExitTimeOut` default); a job cut off that way is failed by `failStale` on the next start. `LAUNCH_AGENTS_DIR` overrides the plist directory.

### Phase 5: always-on operation

- launchd agent, sleep disabled, nightly `pg_dump`.
- Watchdog marks runs without a heartbeat as failed.
- Done when the factory comes back after a reboot with no task stuck in a running state.

### Phase 6: pet-diary onboarding

- Import the "Now" backlog items.
- Add the factory line to pet-diary's CLAUDE.md.
- Add `factory.yaml` to pet-diary with its checks and stages.

## Later

- Parallel tasks: concurrency above 1.
- Runner on jarvis or a dedicated VM.
- More projects.
- Visual checks of the Expo app through a web build or an emulator.

## Open questions

- Permissions for task agents. The driver runs `claude -p` with no permission mode and no allowed-tools list, and pet-diary's `.claude/settings.json` allows nothing, so headless runs only get read-only tools. Planning works; the build stage cannot edit files or commit until this is decided.

- Whether `docs/backlog.html` in pet-diary stays after the import.
