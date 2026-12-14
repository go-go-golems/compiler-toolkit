#!/usr/bin/env bash
set -eu
stem=~/ctk-uu/results/"$1"
# Each path goes once first and once second in a pair. Use fresh processes
# so JIT warmup from the other implementation cannot give one path a lead.
bash tools/uu/timed.sh "$stem" bash -ec '
  for route in direct nanopass nanopass direct; do
    node --conditions=ctk-source "$1" "$route" "$2"
  done > "$3"
' measure "$(dirname "$0")/03-measure.mjs" "$2" "$stem.jsonl"
