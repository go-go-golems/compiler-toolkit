#!/usr/bin/env bash
# 12-build-time-uu.sh — scripts/11 (ctk-c's build time and program size with the tree's C library) on uu's reserved
# CPU (tools/uu/timed.sh: the timing lock, CPU 15), in the copies tools/bench/uu.sh made: ~/ctk-uu/libc-before (b6ffacb,
# the hand-written library) and ~/ctk-uu/libc-after (wasi-libc). scripts/11 itself is this ticket's, copied next to
# them; each run imports the compiler of the copy it runs in. The results come back to OUT (default the ticket's
# various/).
#
#   scripts/12-build-time-uu.sh [OUT]
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
out=${1:-$here/../various}
UU=${UU:-manuel@uu.local}
scp -q "$here/11-build-time.ts" "$UU:ctk-uu/results/libc-11-build-time.ts"
for copy in libc-before libc-after; do
  ssh -o BatchMode=yes "$UU" "COPY=$copy" bash -s <<'REMOTE'
set -euo pipefail
. "$HOME/ctk-uu/env"
cd "$HOME/ctk-uu/$COPY"
res=$HOME/ctk-uu/results/libc-build-time-$COPY
bash tools/uu/timed.sh "$res" node --conditions=ctk-source --stack-size=4000 "$HOME/ctk-uu/results/libc-11-build-time.ts" --out "$res.json" > /dev/null
REMOTE
  scp -q "$UU:ctk-uu/results/libc-build-time-$copy."{json,state.txt} "$out/"
done
echo "results: $out/libc-build-time-libc-{before,after}.{json,state.txt}"
