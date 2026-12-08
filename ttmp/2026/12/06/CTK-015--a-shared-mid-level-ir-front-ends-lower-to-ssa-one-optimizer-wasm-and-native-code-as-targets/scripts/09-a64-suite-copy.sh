#!/usr/bin/env bash
# 09-a64-suite-copy.sh — 06-a64-suite.sh in a copy of its own on bling (CTK-015 phase 2): CTK-012's 01-bling.sh always
# syncs to bling:~/ctk-arm64/ct, which another agent may be using; this syncs the worktree to bling:~/ctk-arm64/NAME
# (default mid2) and runs the same steps there, plus the spec suites round-tripped through mid (--roundtrip):
#   1. rsync (node_modules, outputs, .git and ttmp stay out), `npm ci`, the spec data (into ~/ctk-arm64/_third_party,
#      shared and read-only once fetched);
#   2. npm test in apps/wasm (both test modes);
#   3. the spec suites v1 and v2 compiled to AArch64: plain, --checked, and --roundtrip;
#   4. tools/bench check (work directory ~/ctk-arm64/bench-NAME).
# Pinned to bling's cores 0-3 (at most 4), only under ~/ctk-arm64/. Exit 1 if any step fails.
#   ttmp/.../scripts/09-a64-suite-copy.sh [NAME] [OUT]
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../../../../../.." && pwd)
name=${1:-mid2}
out=${2:-$(mktemp -d)}
host=${BLING:-manuel@bling.local}
mkdir -p "$out"
fail=0
remote() { # a command in ~/ctk-arm64/NAME/apps/wasm, pinned to cores 0-3
  ssh -o BatchMode=yes "$host" "cd ~/ctk-arm64/$name/apps/wasm && taskset -c ${CORES:-0-3} $(printf '%q ' "$@")"
}
step() { # name, command…
  local n=$1; shift
  if "$@" > "$out/$n.log" 2>&1; then echo "ok    $n: $(grep -E "$PATTERN" "$out/$n.log" | tr '\n' ' ')"
  else echo "FAIL  $n: $(grep -E "$PATTERN" "$out/$n.log" | tr '\n' ' ') (log: $out/$n.log)"; fail=1; fi
}
PATTERN='added|extracted|rror'
step sync rsync -a --delete --exclude node_modules --exclude .git --exclude 'apps/wasm/out' --exclude 'apps/wasm/bench/out' \
  --exclude 'apps/c/out' --exclude 'tools/bench/out' --exclude ttmp "$root/" "$host:ctk-arm64/$name/"
step npm-ci remote bash -c 'cd ../.. && npm ci --no-audit --no-fund --loglevel=error'
step spec-fetch remote npm run spec:fetch
PATTERN='^ℹ (pass|fail) |^v[12]: [0-9]+ passed|scripts failing'
step npm-test remote npm test
step spec-plain remote npm run spec:a64 -- --jobs 4
step spec-checked remote npm run spec:a64 -- --checked --jobs 4
step spec-roundtrip remote npm run spec:a64 -- --roundtrip --jobs 4
PATTERN='ok|MISMATCH|rror|checked'
step bench-check remote node --conditions=ctk-source --stack-size=4000 ../../tools/bench/bench.ts check --work "../../../bench-$name"
echo "logs: $out"
exit $fail
