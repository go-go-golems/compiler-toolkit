#!/usr/bin/env bash
# batch bash .../00-run.sh 01-bootstrap.mjs [stage]
set -euo pipefail
s=$(realpath "$(dirname "$0")")
mkdir -p "$s/work"
export TMPDIR="$s/work"
script=$1
shift
exec node --conditions=ctk-source --stack-size=4000 --max-old-space-size=8192 "$s/$script" "$@"
