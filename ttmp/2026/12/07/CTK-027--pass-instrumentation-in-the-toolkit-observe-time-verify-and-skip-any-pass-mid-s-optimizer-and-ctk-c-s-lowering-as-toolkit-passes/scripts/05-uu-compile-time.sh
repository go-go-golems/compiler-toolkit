#!/usr/bin/env bash
# 05-uu-compile-time.sh — ctk-c's compile time of SQLite (speedtest1, sqltest) and Doom on uu's reserved CPU
# (tools/uu/timed.sh), for a base commit and for this worktree, without instruments and with them (trace, time):
# whether instrumentation costs anything unused, and what trace and time cost when on. Run from the repo root:
#   ttmp/2026/12/07/CTK-027--*/scripts/05-uu-compile-time.sh BASE [ROUNDS]     (BASE: e.g. 0f36cec; ROUNDS default 5)
# Detached on uu (setsid nohup); results in uu:~/ctk-uu/results/ctk027-*.txt and .state.txt.
set -euo pipefail
base=${1:?usage: $0 BASE [ROUNDS]}; rounds=${2:-5}
repo=$(git rev-parse --show-toplevel)
script=$(cd "$(dirname "$0")" && pwd)/03-compile-time-and-hash.ts
rel=${script#"$repo/"}
UU=${UU:-manuel@uu.local}
tmp=$(mktemp -d)
git -C "$repo" archive "$base" | tar -x -C "$tmp"
mkdir -p "$tmp/$(dirname "$rel")" && cp "$script" "$tmp/$rel"
ssh -o BatchMode=yes "$UU" 'mkdir -p ~/ctk-uu/ctk027-base ~/ctk-uu/ctk027-head ~/ctk-uu/results'
ex=(--exclude node_modules --exclude .git --exclude 'apps/*/out' --exclude 'apps/*/dist' --exclude tools/bench/out --exclude tools/gate/out --exclude 'ttmp/**/sources')
rsync -a --delete "${ex[@]}" "$tmp/" "$UU:ctk-uu/ctk027-base/"
rsync -a --delete "${ex[@]}" "$repo/" "$UU:ctk-uu/ctk027-head/"
rm -rf "$tmp"
remote='
  set -euo pipefail
  . ~/ctk-uu/env
  rel=$1 rounds=$2
  for t in base head; do (cd ~/ctk-uu/ctk027-$t && npm ci --no-audit --no-fund --loglevel=error > /dev/null); done
  run() { # tree label [instrument]
    local d=~/ctk-uu/ctk027-$1 out=~/ctk-uu/results/ctk027-$2
    (cd "$d" && bash tools/uu/timed.sh "$out" node --conditions=ctk-source --stack-size=4000 "$rel" sqlite doom --rounds "$rounds" ${3:+--instrument $3} > "$out.txt" 2>&1) || echo "$2 failed" >> "$out.txt"
  }
  run base base; run head head; run head head-trace trace; run head head-time time; run base base-2; run head head-2
  echo done > ~/ctk-uu/results/ctk027-done.txt
'
ssh -o BatchMode=yes "$UU" "rm -f ~/ctk-uu/results/ctk027-done.txt; setsid nohup bash -c $(printf '%q' "$remote") uu \"$rel\" $rounds > ~/ctk-uu/results/ctk027-driver.log 2>&1 < /dev/null &"
echo "started on $UU: ~/ctk-uu/results/ctk027-*.txt"
