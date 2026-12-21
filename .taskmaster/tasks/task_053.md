# Task ID: 53

**Title:** launchd agent for the worker

**Status:** pending

**Dependencies:** 52

**Priority:** high

**Description:** scripts/install-launchd.sh also installs local.software-factory-worker.

**Details:**

Same shape as the API agent: /usr/local/bin/node, repo root working dir, RunAtLoad, KeepAlive, ThrottleInterval 10, log ~/Library/Logs/software-factory-worker.log, EnvironmentVariables PATH with /usr/local/bin, /opt/homebrew/bin, /usr/bin, /bin. Do not run the script: it changes files outside the repository. Document in docs/plan.md. See .taskmaster/docs/prd-4c.md.

**Test Strategy:**

bash -n scripts/install-launchd.sh and plutil -lint on the generated plist written to a temp file via an env override of the target directory.
