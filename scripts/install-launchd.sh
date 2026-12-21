#!/usr/bin/env bash
# Runs the API and dashboard (local.software-factory) and the worker (local.software-factory-worker) as launchd agents: they start at login and restart whenever they exit; stop one with `launchctl bootout gui/$(id -u)/<label>`.
# Rerun after `npm run build` to pick up the new build. LAUNCH_AGENTS_DIR overrides where the plists are written.
set -euo pipefail

repo=$(cd "$(dirname "$0")/.." && pwd)
agents=${LAUNCH_AGENTS_DIR:-$HOME/Library/LaunchAgents}

install_agent() {
  local label=$1 entry=$2 log=$3 env=${4:-}
  local plist="$agents/$label.plist"
  cat >"$plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$label</string>
  <key>ProgramArguments</key>
  <array>
    <string>/usr/local/bin/node</string>
    <string>$repo/$entry</string>
  </array>
  <key>WorkingDirectory</key><string>$repo</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>$log</string>
  <key>StandardErrorPath</key><string>$log</string>$env
</dict>
</plist>
EOF
  launchctl bootout "gui/$(id -u)/$label" 2>/dev/null || true
  # bootout returns before the job is gone; bootstrapping too early fails with "5: Input/output error".
  for _ in $(seq 50); do launchctl print "gui/$(id -u)/$label" >/dev/null 2>&1 || break; sleep 0.2; done
  launchctl bootstrap "gui/$(id -u)" "$plist"
  echo "$label loaded, log $log"
}

install_agent local.software-factory packages/engine/dist/api/index.js "$HOME/Library/Logs/software-factory.log"
# The worker spawns claude (~/.local/bin), gh and git, which launchd's default PATH does not find.
install_agent local.software-factory-worker packages/engine/dist/worker/index.js "$HOME/Library/Logs/software-factory-worker.log" "
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>$HOME/.local/bin:/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin</string>
  </dict>"
