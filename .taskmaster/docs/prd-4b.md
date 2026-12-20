# PRD: Phase 4b, UI per design

Updated 20-12-2026. Extends `.taskmaster/docs/prd.md`; its stack, rules and ponytail section apply unchanged.

`docs/design/ui.html` is the approved design. It is the source of truth for layout, CSS custom properties, copy, keyboard shortcuts and interactions. Open it in a browser and read its markup, CSS and script before each UI task. The current web client in `packages/web` was built before the design existed and is replaced.

## Target

- Laptop first: 1440×900 and 1280×800. Below 900 px wide the layout collapses to one column so approving and checking status works on a phone.
- Product name in the header and `<title>`: Millrace.
- Light and dark theme from the design's CSS custom properties, copied verbatim into one stylesheet. Theme choice stored in `localStorage`.
- Leave out the design's "Demo states" menu and its mock data.

## Backend

### Epics

- Table `epics`: id, title, description (Markdown), created_at. Tasks get a nullable `epic_id`. An epic can hold tasks of several projects.
- API: list, create, describe (with its tasks), update. Task create and update accept `epicId`.
- Derived per epic: task counts per board group, total cost, tokens, runs.
- CLI: `factory epic add`, `factory epic list`, `factory task add --epic`.

### Display IDs

- The UI shows tasks as `T-<id>` and epics as `E-<id>`. The database keeps numeric IDs.

### Start

- `POST /api/tasks/:id/start` moves a backlog task to `planning` and enqueues the planning job.

### Readiness

- Replace the free-text readiness with a status (`ready`, `needs_info`) and a list of reasons. The planning prompt asks the agent for both in a fixed format; the planning stage parses and stores them. Migrate existing rows to `needs_info` with the old text as the single reason.

### Review rounds

- `GET /api/tasks/:id/review-rounds` returns rounds with findings per severity, review URL and the decisions list.

### Aggregates

- Task describe returns total cost, tokens, number of runs and agent time (sum of run durations).

## Web client

- Shell: header with logo, breadcrumb, live connection indicator (Live, Reconnecting), theme toggle, Create button; left rail with Overview, Board, Epics; filter bar with search, project, epic, state, priority and a task count.
- Overview: list on the left with "Needs you" (`awaiting_approval`, `review`, `failed`), "Running now" (`planning`, `implementing`, `verifying`, `reviewing`, with elapsed time and the latest tool event), Backlog by priority, recently done; the selected task's detail on the right.
- Board: groups Backlog (`backlog`), Plan and approval (`planning`, `awaiting_approval`), In progress (`implementing`, `verifying`, `reviewing`), Ready to merge (`review`), Done (`done`), Stopped (`failed`, `rejected`). Selecting a card opens its detail in a drawer.
- Task detail: header with ID, project, epic, state, priority, attempt, times; stage bar Plan, Approve, Build, Verify, Review, Merge; description; plan with readiness box; approvals; runs list with a live event log per run; review rounds; cost and tokens; a decision bar fixed at the bottom while the task awaits approval (comment required to reject); Retry on failed tasks; Start on backlog tasks; Open PR on tasks with a pull request.
- Epics: list with progress bars and counts; epic detail with its tasks, description, cost and tokens, and Add task.
- Create: one form for task or epic, as in the design. Keyboard: `N` opens it, `B` opens the board, `Escape` closes drawers and forms.
- Routing with URLs as in the design (`#/overview`, `#/board`, `#/epics/:id`, `#/task/:id`), so links and reloads keep the view.
- Live updates through the existing Server-Sent Events endpoint.

## Acceptance

- API tests cover epics, start, review rounds, readiness and aggregates against `factory_test`.
- Component tests cover overview groups, board grouping, task detail sections per state, epic list and detail, the create form for both types, filters and keyboard shortcuts.
- `npm run build` succeeds and the API serves the new client.
- Out of scope: visual regression tests; Alex compares the built app with the design.
