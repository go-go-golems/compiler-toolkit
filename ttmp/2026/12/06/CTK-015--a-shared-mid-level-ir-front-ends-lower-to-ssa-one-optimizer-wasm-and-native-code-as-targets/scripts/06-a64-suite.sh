#!/usr/bin/env bash
# Replaced by tools/gate (CTK-017): `npm run gate -- full --hosts bling` runs these suites on bling, counts checked.
# 06-a64-suite.sh — CTK-012's AArch64 suite (its scripts/05-suite.sh) on bling, for a tree with CTK-016's tooling:
# the spec data is a pinned download (`npm run spec:fetch`, into ~/ctk-arm64/_third_party) instead of wazero's Go
# checkout, and the benchmark checksums are tools/bench's `check` (it builds for AArch64 on an arm64 host) instead of
# apps/wasm's removed `bench:build`. Steps, each logged into OUT with a summary line on stdout:
#   1. sync this worktree to bling:~/ctk-arm64/ct (CTK-012's 01-bling.sh), `npm ci` there (new workspaces), the spec data;
#   2. npm test in apps/wasm (both test modes; the native tests run AArch64 code there);
#   3. the spec suites v1 and v2 compiled to AArch64, plain and with explicit bounds checks (--checked);
#   4. tools/bench check: every kernel build once, checksums against clang's.
# Uses bling's cores 0-3 only (01-bling.sh pins them) and only ~/ctk-arm64/. Exit 1 if any step fails.
#   ttmp/.../scripts/06-a64-suite.sh [OUT]
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
bling=$(ls -d "$here"/../../CTK-012--*/scripts)/01-bling.sh
out=${1:-$(mktemp -d)}
mkdir -p "$out"
fail=0
step() { # name, command…
  local name=$1; shift
  if "$@" > "$out/$name.log" 2>&1; then echo "ok    $name: $(grep -E "$PATTERN" "$out/$name.log" | tr '\n' ' ')"
  else echo "FAIL  $name: $(grep -E "$PATTERN" "$out/$name.log" | tr '\n' ' ') (log: $out/$name.log)"; fail=1; fi
}
PATTERN='added|extracted|rror'
step sync "$bling" true
export NO_SYNC=1
step npm-ci "$bling" bash -c 'cd ../.. && npm ci --no-audit --no-fund --loglevel=error'
step spec-fetch "$bling" npm run spec:fetch
PATTERN='^ℹ (pass|fail) |^v[12]: [0-9]+ passed|scripts failing'
step npm-test "$bling" npm test
step spec-plain "$bling" npm run spec:a64 -- --jobs 4
step spec-checked "$bling" npm run spec:a64 -- --checked --jobs 4
PATTERN='ok|MISMATCH|rror|checked'
step bench-check "$bling" node --conditions=ctk-source --stack-size=4000 ../../tools/bench/bench.ts check --work ../../../bench-mid1
echo "logs: $out"
exit $fail
