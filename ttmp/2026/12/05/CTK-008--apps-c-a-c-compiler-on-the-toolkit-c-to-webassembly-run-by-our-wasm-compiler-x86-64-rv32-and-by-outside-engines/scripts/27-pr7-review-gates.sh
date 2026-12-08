#!/usr/bin/env bash
# 27-pr7-review-gates.sh — CTK-008: the gates for PR #7's review fixes (if-select order, bit-field store order, packed
# bit-fields that cross their unit): apps/c's tests, c-testsuite on three engines, GCC torture on two, the benchmarks'
# checksums, and whether ctk-c's modules of the 13 benchmarks changed (against a checkout of the code before the fixes).
#   ttmp/.../scripts/27-pr7-review-gates.sh OUT_DIR BEFORE_CHECKOUT     (from the repository root)
set -uo pipefail
OUT=${1:?usage: 27-pr7-review-gates.sh OUT_DIR BEFORE_CHECKOUT}; BEFORE=${2:?usage}
S=$(dirname "$0")   # relative to the repository root, the same in both checkouts
N="node --conditions=ctk-source --stack-size=4000"
mkdir -p "$OUT"
# never during a timed run on this machine (CTK-009 Step 6: run 3 overlapped this script)
until [ ! -e ~/.cache/ctk-timing.active ]; do sleep 30; done
npm test -w apps/c > "$OUT/test.log" 2>&1; echo "apps/c npm test exit $?: $(grep -E '^ℹ (pass|fail)' "$OUT/test.log" | tr '\n' ' ')"
$N "$S/12-c-testsuite.ts" --engines interp,native,rv32emu --jobs 4 --out "$OUT/ctsuite.json" > "$OUT/ctsuite.log" 2>&1; echo "c-testsuite exit $?:"; tail -4 "$OUT/ctsuite.log"
$N "$S/13-gcc-torture.ts" --engines interp,native --jobs 4 --out "$OUT/torture.json" > "$OUT/torture.log" 2>&1; echo "torture exit $?:"; tail -6 "$OUT/torture.log"
$N "$S/03-bench-checksums.ts" > "$OUT/bench.log" 2>&1; echo "bench checksums exit $?:"; tail -2 "$OUT/bench.log"
$N "$S/20-bench-images.ts" --out "$OUT/images-after" --ctkc-only > "$OUT/images-after.log" 2>&1
(cd "$BEFORE" && $N "$S/20-bench-images.ts" --out "$OUT/images-before" --ctkc-only)   # the old checkout's own copy, so it imports the old compiler > "$OUT/images-before.log" 2>&1
echo "ctk-c's benchmark modules that changed:"; for f in "$OUT"/images-after/ctkc/*.wasm; do b=$(basename "$f"); cmp -s "$f" "$OUT/images-before/ctkc/$b" || echo "  $b"; done; echo "(end)"
