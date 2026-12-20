# Review fix, round {{round}}

Apply the `ponytail` skill at level `full`.

## Open review threads

{{findings}}

## Instructions

For each thread:
1. Judge it: `real_issue`, `false_positive` or `intended`.
2. For `real_issue`, fix the code. For the others, change nothing.
3. Reply on the thread with what you did or why no change is needed.
4. Resolve the thread, unless it was opened by a human and you rejected it.

Then run the project checks, commit the fixes with the message `fix: address review round {{round}} findings` and push.

End with one JSON array and nothing after it, one entry per thread:
[{"threadId": "<id>", "judgment": "real_issue" | "false_positive" | "intended", "reason": "<why>"}]
