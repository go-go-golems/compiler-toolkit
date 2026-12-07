#!/usr/bin/env bash
# 13-csmith-uu-libcdoom.sh — CTK-011's Csmith campaign (scripts/40-csmith.ts, on wasi-libc since CTK-018) on uu,
# natively, for the integration branch ctk-018/libc-doom (wasi-libc and Doom on main): scripts/10's run with the copy
# ~/ctk-uu/libcdoom-csmith (not ~/ctk-uu/libcdoom, which tools/bench/uu.sh rewrites with rsync --delete) and output
# in ~/ctk-uu/results/libcdoom-csmith-START/. libc/dist (the package's shipped library, not in git) stays out of the
# copy, as in the gate's copies. Prints the remote PID to wait on.
#
#   scripts/13-csmith-uu-libcdoom.sh [START] [COUNT]      default seeds 46000..46399
set -euo pipefail
START=${1:-46000}
COUNT=${2:-400}
UU=${UU:-manuel@uu.local}
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../../../../.." && pwd)
ssh -o BatchMode=yes "$UU" 'mkdir -p ~/ctk-uu/libcdoom-csmith'
rsync -a --delete --exclude '.git' --exclude 'out/' --exclude 'tools/gate/out/' --exclude 'apps/c/libc/dist/' \
  --exclude 'ttmp/**/sources' "$repo/" "$UU:ctk-uu/libcdoom-csmith/"
ssh -o BatchMode=yes "$UU" "START=$START COUNT=$COUNT" bash -s <<'REMOTE'
set -euo pipefail
. "$HOME/ctk-uu/env"
out=$HOME/ctk-uu/results/libcdoom-csmith-$START
rm -rf "$out"; mkdir -p "$out"
cd "$HOME/ctk-uu/libcdoom-csmith/apps/c"
script=$(ls -d "$HOME"/ctk-uu/libcdoom-csmith/ttmp/2026/12/06/CTK-011--*/scripts/40-csmith.ts)
setsid nohup node --conditions=ctk-source --stack-size=4000 "$script" --count "$COUNT" --start "$START" --jobs 4 \
  --engines native --rv32-every 0 --work "$out/work" > "$out/batch.log" 2>&1 < /dev/null &
echo $!
REMOTE
