TASK: Implement ONE task or subtask from the Task Master backlog of this repository.

Read `.taskmaster/docs/prd.md`, `.taskmaster/docs/prd-4b.md`, `.taskmaster/docs/prd-4c.md` and `docs/plan.md` before you start. They are the requirements. For UI tasks, `docs/design/ui.html` is the approved design.

PROCESS:
1. `task-master next`, then `task-master show <id>`. Set it in progress: `task-master set-status --id=<id> --status=in-progress`.
2. Apply the `ponytail` skill at level full for the whole task: the smallest complete change, no unrequested abstractions, a test for non-trivial logic.
3. Postgres is already running on `127.0.0.1:54329` with databases `factory` and `factory_test` (user and password `factory`). Never run docker. If Postgres is unreachable, output <loop-blocked>Postgres unreachable</loop-blocked>.
4. Implement the task with its tests.
5. Gate: `npm run typecheck && npm run lint && npm test` must exit 0. Before the workspace exists, run the checks the task's test strategy names.
6. Review the uncommitted change with the `ponytail-review` skill. Fix every Must fix and Should fix finding, then run the gate again.
7. Update `docs/plan.md` if a decision changed.
8. `task-master set-status --id=<id> --status=done`.
9. Commit everything, including `.taskmaster/tasks/tasks.json` and the progress file: `git add -A && git commit -m "feat(<scope>): <what> (task <id>)"`. Use conventional commit types.
10. Append to the progress file: task ID, what was done, learnings for the next iteration, review findings you rejected and why.

RULES:
- Complete ONLY ONE task per iteration, then stop.
- Never call Claude, GitHub or the network from tests. Use the fakes.
- Never push, never open PRs, never touch files outside this repository.
- Stop every server or background process you start before the iteration ends.
- If a command is denied by the sandbox or the permission rules, do not work around it. Record it in the progress file and output <loop-blocked>REASON</loop-blocked>.
- If the gate cannot pass after a reasonable effort, or the task needs a decision the PRD does not make, set the task to `blocked`, write why in the progress file, commit, and output <loop-blocked>REASON</loop-blocked>. Alex fixes blockers; do not continue with other tasks.
- If all tasks are done, output <loop-complete>ALL_DONE</loop-complete>.
