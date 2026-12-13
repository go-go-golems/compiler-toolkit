#!/usr/bin/env bash
set -euo pipefail
export TMPDIR="$(realpath "$(dirname "$0")")/work"
mkdir -p "$TMPDIR"
exec node --conditions=ctk-source --test "${@:-apps/js/test/stdin.test.ts}"
