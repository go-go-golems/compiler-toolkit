#!/usr/bin/env bash
set -euo pipefail
stem=~/ctk-uu/results/"$1"
bash tools/uu/timed.sh "$stem" bash -ec '
  variants=(control candidate scan)
  for ((rotation=0; rotation<${#variants[@]}; rotation++)); do
    for engine in vm native; do
      for ((k=0; k<${#variants[@]}; k++)); do
        case=${variants[(rotation+k)%${#variants[@]}]}
        node --conditions=ctk-source --stack-size=4000 "$1" "$engine" "$case" "$rotation" "$2" "$3"
      done
    done
  done > "$4"
' perf05 "$(dirname "$0")/07-programs.mjs" "$2" "$1" "$stem.jsonl"
