#!/usr/bin/env bash
set -eu
stem="$HOME/ctk-uu/results/$1"
commit=$2
work=$3
shift 3
bash tools/uu/timed.sh "$stem" bash -ec '
  script=$1
  log=$2
  commit=$3
  dir=$4
  shift 4
  mkdir -p "$dir"
  : > "$log"
  for fixture in "$@"; do
    for mode in fresh session; do
      # Same stack and heap as tools/bench-js/js.ts. Isolate peak RSS per process.
      node --conditions=ctk-source --stack-size=4000 --max-old-space-size=8192 "$script" "$fixture" "$mode" "$commit" "$dir" >> "$log"
    done
  done
' session "$(dirname "$0")/02-session.mjs" "$stem.jsonl" "$commit" "$work" "$@"
