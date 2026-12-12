#!/usr/bin/env bash
# i-04-bling-driver.sh — CTK-JS-018 integration: the bling timing runs one after another (i-01 holds bling's timing
# lock per run; running them in sequence also keeps one build at a time on the A725 cores 0-3). Each: start, poll its
# pid every 60 s, fetch the results into OUT.
#   i-04-bling-driver.sh BEFORE_WORKTREE AFTER_WORKTREE OUT
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
b=${1:?BEFORE}; a=${2:?AFTER}; out=${3:?OUT}
builds=node,ours,ours-pgo,ours-wasm,ours-pgo-wasm
run() { # TREE NAME LABEL options…
  local tree=$1 name=$2 label=$3; shift 3
  echo "== $(date +%T) start $label"
  "$here/i-01-bling-bench-detached.sh" start "$tree" "$name" "$label" "$@"
  sleep 30
  while [ -n "$("$here/i-01-bling-bench-detached.sh" pid "$label")" ]; do sleep 60; done
  "$here/i-01-bling-bench-detached.sh" fetch "$label" "$out"
  echo "== $(date +%T) end $label: $(tail -1 "$out/$label.out" 2>/dev/null)"
}
run "$b" js018i-b js018i-bling-before-k --rounds 3 --workloads kernels --builds $builds
run "$a" js018i-a js018i-bling-after-k  --rounds 3 --workloads kernels --builds $builds
run "$b" js018i-b js018i-bling-before-p --rounds 3 --workloads programs --builds $builds
run "$a" js018i-a js018i-bling-after-p  --rounds 3 --workloads programs --builds $builds
echo "== $(date +%T) all done"
