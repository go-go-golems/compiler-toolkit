#!/usr/bin/env bash
# Run this in its own worktree. Only the generated fixture and reports are rewritten.
set -euo pipefail
t=ttmp/2026/12/16/CTK-CL-RET7--review-compiler-evidence-and-declared-gate-inputs
gate=ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate
npm run -s gate -- link "$t/gate/52-edit.ts"
trap 'npm run -s gate -- unlink 52-edit.local.ts' EXIT
collect() {
  local label="$1" report id
  report="$t/sources/02-$label.json"
  "$gate" test --base 8df03f6 --no-supersede --also cl/proof-edit --suites cl/proof-edit --json "$report"
  id=$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))[0]["view"]["id"])' "$report")
  for arch in x64 arm64; do
    "$gate" log "$id" "cl/proof-edit@$arch" --tail 12 | sed -E 's/[[:blank:]]+$//' >"$t/sources/02-$label-$arch.txt"
  done
}
echo "console.log('OBSERVED first')" >"$t/scripts/02-driver.mjs"
collect first
echo "console.log('OBSERVED other')" >"$t/scripts/02-driver.mjs"
collect changed
# Reports from the last request and a new note must not invalidate the driver.
echo "An unrelated note" >"$t/sources/02-note.txt"
collect repeat
