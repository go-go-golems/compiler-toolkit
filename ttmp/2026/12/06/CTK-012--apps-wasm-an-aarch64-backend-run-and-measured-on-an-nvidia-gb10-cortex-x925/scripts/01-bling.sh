#!/usr/bin/env bash
# 01-bling.sh — run a command in apps/wasm on bling (the GB10, aarch64), after syncing this worktree to
# bling:~/ctk-arm64/ct (rsync; node_modules, outputs, .git and ttmp stay out; node_modules there comes from its own
# `npm ci`), and this ticket's scripts to bling:~/ctk-arm64/scripts. The command runs with bling's Go module cache in ~/ctk-arm64/gomod (wazero v1.9.0's spec scripts),
# pinned to the A725 cores 0-3 (at most 4 cores for builds and tests; timed runs use scripts/03-*, pinned to an X925).
#
#   scripts/01-bling.sh npm run spec -- --a64 v1 i32         (from anywhere; the worktree is found from this file)
#   NO_SYNC=1 scripts/01-bling.sh …                          skip the rsync
#   CORES=0-1 scripts/01-bling.sh …                          other cores
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../../../../../.." && pwd)
host=${BLING:-manuel@bling.local}
if [ -z "${NO_SYNC:-}" ]; then
  rsync -a --delete --exclude node_modules --exclude .git --exclude 'apps/wasm/out' --exclude 'apps/wasm/bench/out' \
    --exclude ttmp "$root/" "$host:ctk-arm64/ct/"
  rsync -a "$here/" "$host:ctk-arm64/scripts/"   # this ticket's scripts, for commands that run them there
fi
cmd=$(printf '%q ' "$@")
ssh -o BatchMode=yes "$host" "export GOMODCACHE=\$HOME/ctk-arm64/gomod GOCACHE=\$HOME/ctk-arm64/gocache GOPATH=\$HOME/ctk-arm64/gopath PATH=\$HOME/.local/go/bin:\$PATH; cd ~/ctk-arm64/ct/apps/wasm && taskset -c ${CORES:-0-3} $cmd"
