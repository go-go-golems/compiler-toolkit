#!/usr/bin/env bash
# 17-uu.sh — run a command in a worktree's copy on uu.local (~/ctk-uu/<NAME>), after syncing the worktree there
# (rsync; node_modules, .git, outputs and ttmp stay out; `npm ci` there makes node_modules). With SYNC_THIRD_PARTY=1
# the corpora in ../_third_party (c-testsuite, gcc-torture, …) are synced to ~/ctk-uu/_third_party first (read-only
# inputs; never executed). uu is shared by every agent: keep a command to at most JOBS (default 8) parallel jobs.
#   scripts/17-uu.sh WORKTREE NAME CMD…        e.g. 17-uu.sh ~/…/compiler-toolkit-wt/wasm wasm npm test -w apps/wasm
#   NO_SYNC=1 …                                skip the rsync
set -euo pipefail
UU=${UU:-manuel@uu.local}
wt=${1:?usage: $0 WORKTREE NAME CMD…}; name=${2:?NAME}; shift 2
if [ -z "${NO_SYNC:-}" ]; then
  ssh -o BatchMode=yes "$UU" "mkdir -p ~/ctk-uu/$name ~/ctk-uu/_third_party"
  rsync -a --delete --exclude node_modules --exclude .git --exclude 'apps/*/out' --exclude 'apps/wasm/bench/out' \
    --exclude ttmp "$wt/" "$UU:ctk-uu/$name/"
  rsync -a "$(cd "$(dirname "$0")" && pwd)/" "$UU:ctk-uu/scripts/"
  if [ -n "${SYNC_THIRD_PARTY:-}" ]; then
    rsync -a "${CTK_THIRD_PARTY:-$wt/../_third_party}/" "$UU:ctk-uu/_third_party/"
  fi
fi
cmd=$(printf '%q ' "$@")
ssh -o BatchMode=yes "$UU" ". ~/ctk-uu/env; export JOBS=${JOBS:-8}; cd ~/ctk-uu/$name && $cmd"
