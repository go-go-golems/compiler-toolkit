#!/usr/bin/env bash
# CTK-045: record the IR of both toys before specialization, right after it, and after optimization (02), and the
# per-copy check and fact validation (03), into the ticket's sources/.
# Usage: 06-record-ir-and-checks.sh   (run from anywhere)
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../../../../.." && pwd)
SRC="$HERE/../sources"
cd "$REPO/apps/c"
cp "$HERE/02-print-specialized.ts" test/specialize/.p.ts
cp "$HERE/03-check-copies.ts" test/specialize/.c.ts
trap 'rm -f test/specialize/.p.ts test/specialize/.c.ts' EXIT
for toy in toy tagged; do
  main="$HERE/05-debug-mains/$toy-debug-main.c"
  fns=sum; [ $toy = toy ] && fns=sum,negsum
  STAGE=before FNS=run,$fns node --conditions=ctk-source test/specialize/.p.ts "$main" > "$SRC/02-$toy-ir-1-before.txt"
  STAGE=raw FNS=$fns node --conditions=ctk-source test/specialize/.p.ts "$main" > "$SRC/02-$toy-ir-2-specialized.txt"
  STAGE=after FNS=$fns node --conditions=ctk-source test/specialize/.p.ts "$main" > "$SRC/02-$toy-ir-3-optimized.txt"
  node --conditions=ctk-source test/specialize/.c.ts "$main" > "$SRC/03-$toy-per-copy-check.txt"
  echo "$toy: $(wc -l < "$SRC/02-$toy-ir-2-specialized.txt") lines specialized; $(head -2 "$SRC/03-$toy-per-copy-check.txt" | tr '\n' ' ')"
done
