#!/usr/bin/env bash
# From the worktree root, batch bash <ticket>/scripts/05-bootstrap.sh
set -euo pipefail
s=$(realpath "$(dirname "$0")")
bash "$s/00-run.sh" 01-train.mjs
bash "$s/00-run.sh" 02-build.mjs
bash "$s/03-generate.sh"
bash "$s/00-run.sh" 04-check.mjs
