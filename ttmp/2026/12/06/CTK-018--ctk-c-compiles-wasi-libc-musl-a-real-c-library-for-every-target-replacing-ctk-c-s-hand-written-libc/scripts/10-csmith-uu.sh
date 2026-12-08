#!/usr/bin/env bash
# 10-csmith-uu.sh — CTK-011's Csmith campaign (scripts/40-csmith.ts, adapted to wasi-libc by CTK-018) on uu, natively
# (the user: native only by default): a copy of this worktree in ~/ctk-uu/libc (rsync), then the batch detached, its
# output and summary in ~/ctk-uu/results/libc-csmith-START/. Prints the remote PID to wait on.
#
#   scripts/10-csmith-uu.sh [START] [COUNT]      default seeds 40000..40399 (400: about 300 compared, as before)
set -euo pipefail
START=${1:-40000}
COUNT=${2:-400}
UU=${UU:-manuel@uu.local}
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../../../../.." && pwd)
rsync -a --delete --exclude '.git' --exclude 'out/' --exclude 'tools/gate/out/' "$repo/" "$UU:ctk-uu/libc/"
ssh -o BatchMode=yes "$UU" "START=$START COUNT=$COUNT" bash -s <<'REMOTE'
set -euo pipefail
. "$HOME/ctk-uu/env"
out=$HOME/ctk-uu/results/libc-csmith-$START
rm -rf "$out"; mkdir -p "$out"
cd "$HOME/ctk-uu/libc/apps/c"
script=$(ls -d "$HOME"/ctk-uu/libc/ttmp/2026/12/06/CTK-011--*/scripts/40-csmith.ts)
setsid nohup node --conditions=ctk-source --stack-size=4000 "$script" --count "$COUNT" --start "$START" --jobs 4 \
  --engines native --rv32-every 0 --work "$out/work" > "$out/batch.log" 2>&1 < /dev/null &
echo $!
REMOTE
