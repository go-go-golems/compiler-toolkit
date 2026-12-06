#!/usr/bin/env bash
# 17-uu.sh — run a command in a worktree's copy on uu.local (~/ctk-uu/<NAME>), after syncing the worktree there
# (rsync; node_modules, .git, outputs and the tickets' downloaded sources stay out; `npm ci` there makes node_modules).
# The tickets' scripts come along, so an agent's own scripts are at ~/ctk-uu/<NAME>/ttmp/…/scripts/. The shared scripts
# in ~/ctk-uu/scripts/ (16-19, 30) are always synced from the coordinator's worktree (CANON below), whichever copy of
# this script runs: a worktree on an older base would otherwise put older shared scripts back. Use this file from the
# coordinator's worktree (ctk-011/realworld), not a copy in another branch. With SYNC_THIRD_PARTY=1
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
    --exclude 'ttmp/**/sources' "$wt/" "$UU:ctk-uu/$name/"
  canon=$(echo /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/realworld/ttmp/2026/12/06/CTK-011--*/scripts)
  rsync -a "$canon/" "$UU:ctk-uu/scripts/"
  if [ -n "${SYNC_THIRD_PARTY:-}" ]; then
    rsync -a "${CTK_THIRD_PARTY:-$wt/../_third_party}/" "$UU:ctk-uu/_third_party/"
  fi
fi
cmd=$(printf '%q ' "$@")
ssh -o BatchMode=yes "$UU" ". ~/ctk-uu/env; export JOBS=${JOBS:-8}; cd ~/ctk-uu/$name && $cmd"
