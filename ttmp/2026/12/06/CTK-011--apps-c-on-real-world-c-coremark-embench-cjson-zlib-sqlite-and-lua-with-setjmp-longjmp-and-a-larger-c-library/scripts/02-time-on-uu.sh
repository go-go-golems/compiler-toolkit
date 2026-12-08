#!/usr/bin/env bash
# 02-time-on-uu.sh — the real-world time step (apps/c/realworld/realworld.ts time: gcc -O2, clang -O2, clang→wasm32 on
# our x86-64 backend, ctk-c on our x86-64 backend) on uu.local, the machine for timed runs since 2026-12-06 (the user:
# "move all tests from pve to uu which is beefy beefy"). Through the coordinator's ctk-011/realworld scripts:
# 17-uu.sh syncs this worktree to ~/ctk-uu/<NAME> (and _third_party with the archives), and 19-uu-timed.sh holds the
# timing lock, pins the command to the reserved CPU 15, keeps other processes off the reserved L3 group and records
# interference and the core's clock in the .state.txt. Builds happen inside the timed command (one at a time, before
# each program's runs); only the runs are measured.
#
#   scripts/02-time-on-uu.sh [realworld.ts time options and projects]     e.g. … coremark --builds gcc,ctk-c
#
# Native builds go to ~/ctk-uu/_third_party/native/ on uu, never into the worktree. Results: timings.json, timings.md
# and time.state.txt, copied back to apps/c/out/realworld-time/ here.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
wt="$(cd "$here/../../../../../.." && pwd)"
uu_scripts="${UU_SCRIPTS:-$(ls -d "$(dirname "$wt")"/realworld/ttmp/2026/12/06/CTK-011--*/scripts | head -1)}"
name=${NAME:-harness}
UU=${UU:-manuel@uu.local}
commit="$(git -C "$wt" rev-parse --short HEAD)$(git -C "$wt" diff --quiet HEAD -- apps || echo +)"
SYNC_THIRD_PARTY=1 "$uu_scripts/17-uu.sh" "$wt" "$name" env CTK_COMMIT="$commit" bash -c '
  set -euo pipefail
  [ -d node_modules ] || npm ci --no-audit --no-fund --loglevel=error > /dev/null
  cd apps/c && mkdir -p out/realworld-time
  bash ~/ctk-uu/scripts/19-uu-timed.sh "$PWD/out/realworld-time/time" \
    node --conditions=ctk-source --stack-size=4000 realworld/realworld.ts time --work out/realworld-time "$@" \
    || echo "time step: some builds or runs failed (see timings.md)"
' time-step "$@"
mkdir -p "$wt/apps/c/out/realworld-time"
rsync -a "$UU:ctk-uu/$name/apps/c/out/realworld-time/"{timings.json,timings.md,time.state.txt} "$wt/apps/c/out/realworld-time/"
echo "timings: $wt/apps/c/out/realworld-time/timings.md"
