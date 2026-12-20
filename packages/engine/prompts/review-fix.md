# Review fix, round {{round}}

Apply the `ponytail` skill at level `full`.

## Findings of this round on {{pr}}

{{findings}}

## Instructions

Handle every unresolved review thread on the PR: the findings above and any thread a human opened. For each thread:
1. Judge it: `real_issue`, `false_positive` or `intended`.
2. For `real_issue`, fix the code. For the others, change nothing.
3. Reply on the thread with what you did or why no change is needed.
4. Resolve the thread, unless it was opened by a human and you rejected it.

Commit the fixes with the message `fix: address review round {{round}} findings`. Do not push: the factory runs the project's check commands and pushes.

End with one JSON array and nothing after it, one entry per thread:
[{"finding": "<file>:<line> <what the thread asked for>", "judgment": "real_issue" | "false_positive" | "intended", "reason": "<why>"}]
