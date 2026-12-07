#!/usr/bin/env bash
# Replaced by tools/gate (CTK-017): `npm run gate -- full --hosts bling` runs these suites on bling, counts checked.
# 05-suite.sh — the whole AArch64 correctness suite against bling, in one command from this machine:
#   1. sync this worktree to bling:~/ctk-arm64/ct (01-bling.sh);
#   2. npm test there (both test modes; the native tests run AArch64 code there);
#   3. the spec suites v1 and v2 compiled to AArch64, plain and with explicit bounds checks (--checked);
#   4. bench:build (our two builds of the 13 benchmarks and their SIMD modules), then every checksum against native's
#      (03-bench-checksums.sh; gcc's builds too).
# Each step's log goes to OUT (default: a scratch directory), and a summary line per step to stdout. Exit 1 if any
# step fails. Uses at most 4 cores on bling (cores 0-3, A725), and does not take the timing lock: do not run it during
# a timed run.
#   ttmp/.../scripts/05-suite.sh [OUT]
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
out=${1:-$(mktemp -d)}
mkdir -p "$out"
fail=0
step() { # name, command…
  local name=$1; shift
  if "$@" > "$out/$name.log" 2>&1; then echo "ok    $name: $(grep -E "$PATTERN" "$out/$name.log" | tr '\n' ' ')"
  else echo "FAIL  $name: $(grep -E "$PATTERN" "$out/$name.log" | tr '\n' ' ') (log: $out/$name.log)"; fail=1; fi
}
PATTERN='^ℹ (pass|fail) |^v[12]: [0-9]+ passed|scripts failing'
step sync "$here/01-bling.sh" true
export NO_SYNC=1
step npm-test "$here/01-bling.sh" npm test
step spec-plain "$here/01-bling.sh" npm run spec:a64 -- --jobs 4
step spec-checked "$here/01-bling.sh" npm run spec:a64 -- --checked --jobs 4
PATTERN='rror'
step bench-build "$here/01-bling.sh" npm run bench:build
PATTERN='MISMATCH'
step checksums "$here/01-bling.sh" bash /home/manuel/ctk-arm64/scripts/03-bench-checksums.sh
echo "logs: $out"
exit $fail
