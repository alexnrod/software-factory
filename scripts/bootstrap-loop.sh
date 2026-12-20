#!/usr/bin/env bash
# Runs the Task Master loop that builds Phases 0–4 on the bootstrap branch.
# Usage: scripts/bootstrap-loop.sh [iterations]   PUSH=1 pushes the branch every 10 minutes.
set -euo pipefail
cd "$(dirname "$0")/.."

iterations="${1:-30}"
[ "$(git rev-parse --abbrev-ref HEAD)" = bootstrap ] || { echo "Check out the bootstrap branch first." >&2; exit 1; }
[ -n "${CLAUDE_CODE_OAUTH_TOKEN:-}" ] || echo "CLAUDE_CODE_OAUTH_TOKEN is not set: the loop uses the interactive sign-in, which can expire." >&2

if [ "${PUSH:-0}" = 1 ]; then
  (while sleep 600; do git push -q origin bootstrap || true; done) &
  pusher=$!
  trap 'kill "$pusher" 2>/dev/null; git push -q origin bootstrap || true' EXIT
fi

caffeinate -is task-master loop -n "$iterations" \
  --prompt .taskmaster/prompts/bootstrap.md \
  --progress-file .taskmaster/loop-progress.txt
