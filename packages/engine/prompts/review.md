# Review, round {{round}}

Apply the `ponytail-review` skill to the pull request {{pr}}.

Task: {{title}}
Description: {{description}}

## Previous decisions

These findings were judged false positives or intended behavior. Do not raise them again:

{{decisions}}

## Instructions

Post one GitHub review with event COMMENT. Put each finding as an inline comment on its line, starting with `ponytail-review (round {{round}}):`. Post no review if you find nothing to fix. Change no files.

End with one JSON object and nothing after it:
{"reviewUrl": "<url of the review>" | null, "findings": [{"path": "<file>", "line": <line>, "severity": "<severity>", "comment": "<finding>"}]}
