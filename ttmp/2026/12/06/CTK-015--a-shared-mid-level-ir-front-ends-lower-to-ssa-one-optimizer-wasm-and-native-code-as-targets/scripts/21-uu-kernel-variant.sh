#!/usr/bin/env bash
# 21-uu-kernel-variant.sh — kernel objects of the worktree as it is now, built on uu (CTK-015 phase 4b), so that one
# timed run can compare several states of the tree (`bench.ts run --extra NAME=DIR` for each). Copies the worktree to
# ~/ctk-uu/NAME as tools/bench/uu.sh does and builds BUILDS (default ours,ctkc) into ~/ctk-uu/results/VARIANT-work;
# the objects are then ~/ctk-uu/results/VARIANT-work/<build>/<kernel>.so. Nothing is timed. Takes seconds.
#
#   21-uu-kernel-variant.sh WORKTREE NAME VARIANT [BUILDS]     e.g. … . p4b p4b-v1 ours,ctkc
set -euo pipefail
UU=${UU:-manuel@uu.local}
repo=$(cd "${1:?WORKTREE}" && pwd); name=${2:?NAME}; variant=${3:?VARIANT}; builds=${4:-ours,ctkc}
ssh -o BatchMode=yes "$UU" "mkdir -p ~/ctk-uu/$name ~/ctk-uu/results"
rsync -a --delete --exclude node_modules --exclude .git --exclude 'apps/*/out' --exclude 'apps/wasm/bench/out' \
  --exclude tools/bench/out --exclude tools/gate/out --exclude 'ttmp/**/sources' "$repo/" "$UU:ctk-uu/$name/"
ssh -o BatchMode=yes "$UU" ". ~/ctk-uu/env; cd ~/ctk-uu/$name && npm ci --no-audit --no-fund --loglevel=error > /dev/null && \
  node --conditions=ctk-source --stack-size=4000 tools/bench/bench.ts build --builds clang,$builds --work ~/ctk-uu/results/$variant-work 2>&1 | grep -v '^selftest'"
