# Planning

Apply the `ponytail` skill at level `full`.

Analyze the following task and the current codebase. Do not change any files.

Task: {{title}}
Description: {{description}}

Provide:
1. A step-by-step implementation plan
2. Files that will be created or modified
3. Potential risks or blockers
4. Readiness: `ready` if the task can be implemented as described, `needs_info` if a human must answer questions or remove blockers first, with the reasons

End with one JSON object and nothing after it:
{"plan": "<steps, files, risks as Markdown>", "status": "ready" | "needs_info", "reasons": ["<one reason per item>"]}
