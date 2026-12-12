#!/usr/bin/env bash
# CTK-045 step 1 and 2, natively: each toy (apps/c/test/specialize/{toy,tagged}-main.c) built with and without the
# specializer, both outputs compared, then callgrind instruction counts of N = 0 and N = 100 runs of sum(60000).
# Usage: 04-native-and-callgrind.sh [OUTDIR]   (run from anywhere; needs valgrind and the wasi-libc fetch)
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../../../../.." && pwd)
OUT=${1:-$(mktemp -d)}
mkdir -p "$OUT/root"
cd "$REPO/apps/c"
cp "$HERE/01-build-native.ts" test/specialize/.build-native.ts
trap 'rm -f test/specialize/.build-native.ts' EXIT
for toy in toy tagged; do
  for mode in yes no; do
    HOST=$(node --conditions=ctk-source test/specialize/.build-native.ts "test/specialize/$toy-main.c" "$OUT/$toy-$mode.so" "$mode" | tail -1)
  done
  "$HOST" --dir "$OUT/root" "$OUT/$toy-yes.so" "$toy" 0 > "$OUT/$toy-yes.txt"
  "$HOST" --dir "$OUT/root" "$OUT/$toy-no.so" "$toy" 0 > "$OUT/$toy-no.txt"
  diff "$OUT/$toy-yes.txt" "$OUT/$toy-no.txt" && echo "$toy: same output" && cat "$OUT/$toy-yes.txt"
  for mode in yes no; do
    for n in 0 100; do
      c=$(valgrind --tool=callgrind --callgrind-out-file="$OUT/cg.$toy.$mode.$n" "$HOST" --dir "$OUT/root" "$OUT/$toy-$mode.so" "$toy" $n 2>&1 | sed -n 's/.*Collected : //p')
      echo "$toy specialize=$mode N=$n instructions $c"
    done
  done
done
