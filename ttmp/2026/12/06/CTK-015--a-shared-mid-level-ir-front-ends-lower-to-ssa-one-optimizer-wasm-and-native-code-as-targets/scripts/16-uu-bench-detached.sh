#!/usr/bin/env bash
# 16-uu-bench-detached.sh — tools/bench/uu.sh's timed run, detached on uu (CTK-015 phase 4a): uu.sh keeps its ssh
# connection open for the whole run, and a dropped connection kills the run with it. This copies a worktree to
# ~/ctk-uu/NAME exactly as uu.sh does, then starts the same build and timed run under `setsid nohup` on uu and
# returns at once; the run's log is ~/ctk-uu/results/LABEL.out, its results ~/ctk-uu/results/LABEL.{json,md,csv,
# state.txt} (fetch them with `fetch`). Timing goes through tools/uu/timed.sh (the lock, CPU 15) as uu.sh's does.
#
#   16-uu-bench-detached.sh start WORKTREE NAME LABEL [bench options…]   e.g. … start ~/wt/mid-p4a mid4 k1 --rounds 3
#   16-uu-bench-detached.sh pid LABEL                                     the run's pid on uu (empty when it ended)
#   16-uu-bench-detached.sh fetch LABEL OUT_DIR                            copy the results back
set -euo pipefail
UU=${UU:-manuel@uu.local}
cmd=${1:?usage: $0 start|pid|fetch …}; shift
case $cmd in
start)
  repo=$(cd "${1:?WORKTREE}" && pwd); name=${2:?NAME}; label=${3:?LABEL}; shift 3
  case $name in */* | .* | '' | scripts | tools | bin | opt | env | _third_party | results | gates | gate-* | gomod | gocache | gopath)
    echo "$0: NAME '$name' is not a name for a copy" >&2; exit 2 ;;
  esac
  commit="$(git -C "$repo" rev-parse --short HEAD)$(git -C "$repo" diff --quiet HEAD -- apps packages tools || echo +)"
  ssh -o BatchMode=yes "$UU" "mkdir -p ~/ctk-uu/$name ~/ctk-uu/results"
  rsync -a --delete --exclude node_modules --exclude .git --exclude 'apps/*/out' --exclude 'apps/wasm/bench/out' \
    --exclude tools/bench/out --exclude tools/gate/out --exclude 'ttmp/**/sources' "$repo/" "$UU:ctk-uu/$name/"
  script='
    set -euo pipefail
    label=$1 commit=$2; shift 2
    res=$HOME/ctk-uu/results/$label
    n="node --conditions=ctk-source --stack-size=4000"
    npm ci --no-audit --no-fund --loglevel=error > /dev/null
    $n tools/bench/bench.ts build "$@"
    CTK_COMMIT=$commit bash tools/uu/timed.sh "$res" $n tools/bench/bench.ts run --no-build --label "$label" --out "$res.json" "$@"
    echo "== done $(date +%T)"
  '
  q=$(printf '%q ' bash -c "$script" uu.sh "$label" "$commit" "$@")
  # the ssh session may stay open after the start (the job keeps it, though its output is redirected):
  # it is cut after 30 s, and the pid read separately
  timeout 30 ssh -o BatchMode=yes "$UU" ". ~/ctk-uu/env; cd ~/ctk-uu/$name && setsid nohup $q > ~/ctk-uu/results/$label.out 2>&1 < /dev/null & echo \$! > ~/ctk-uu/results/$label.pid" || true
  ssh -o BatchMode=yes "$UU" "cat ~/ctk-uu/results/$label.pid"
  ;;
pid)
  label=${1:?LABEL}
  ssh -o BatchMode=yes "$UU" "p=\$(cat ~/ctk-uu/results/$label.pid 2>/dev/null); [ -n \"\$p\" ] && kill -0 \$p 2>/dev/null && echo \$p || true"
  ;;
fetch)
  label=${1:?LABEL}; out=${2:?OUT_DIR}
  mkdir -p "$out"
  rsync -a "$UU:ctk-uu/results/$label."{json,md,csv,state.txt,out} "$out/" || true
  ls "$out"/"$label".*
  ;;
*) echo "$0: start, pid or fetch" >&2; exit 2 ;;
esac
