#!/usr/bin/env bash
# tools/bench/uu.sh — a timed benchmark run on uu, from the laptop (README.md): copy this worktree to ~/ctk-uu/NAME
# (rsync --delete; node_modules, .git, build outputs and the tickets' downloaded sources stay out), build there on the
# throughput CPUs after sourcing ~/ctk-uu/env, run under tools/uu/timed.sh on the reserved CPU, and copy the results
# (LABEL.json, .md, .csv and timed.sh's .state.txt) from ~/ctk-uu/results/ back to OUT. (Correctness runs on uu go
# through tools/gate, which makes copies of its own.)
#   tools/bench/uu.sh NAME LABEL [bench options…]     e.g. tools/bench/uu.sh cleanup kernels-1 --rounds 3
#   OUT=DIR   where the results come back (default tools/bench/out/results)
# Program workloads build inside the timed command (their run commands come from the build); kernels build before it.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../.." && pwd)
name=${1:?usage: $0 NAME LABEL [bench options…]}; label=${2:?usage: $0 NAME LABEL [bench options…]}; shift 2
case $name in */* | .* | '' | scripts | tools | bin | opt | env | _third_party | results | gates | gate-* | gomod | gocache | gopath)
  echo "$0: NAME '$name' is not a name for a copy" >&2; exit 2 ;;
esac
UU=${UU:-manuel@uu.local}
out=${OUT:-$repo/tools/bench/out/results}
commit="$(git -C "$repo" rev-parse --short HEAD)$(git -C "$repo" diff --quiet HEAD -- apps packages tools || echo +)"
ssh -o BatchMode=yes "$UU" "mkdir -p ~/ctk-uu/$name"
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
'
# the remote shell gets one quoted command line; nonzero also when a cell failed its check: the results come back all the same
ssh -o BatchMode=yes "$UU" ". ~/ctk-uu/env; cd ~/ctk-uu/$name && $(printf '%q ' bash -c "$script" uu.sh "$label" "$commit" "$@")" && rc=0 || rc=$?
mkdir -p "$out"
rsync -a "$UU:ctk-uu/results/$label."{json,md,csv,state.txt} "$out/"
echo "results: $out/$label.{json,md,csv,state.txt}"
exit $rc
