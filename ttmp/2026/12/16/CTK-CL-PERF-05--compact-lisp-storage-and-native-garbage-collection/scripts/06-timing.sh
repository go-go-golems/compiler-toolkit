#!/usr/bin/env bash
set -euo pipefail
stem=~/ctk-uu/results/"$1"
bash tools/uu/timed.sh "$stem" bash -ec '
  cohort=(heap vm native)
  for ((rotation=0; rotation<${#cohort[@]}; rotation++)); do
    for lead in 0 1; do
      order=$((2*rotation+lead))
      variants=(control candidate)
      if (( lead )); then variants=(candidate control); fi
      for ((k=0; k<${#cohort[@]}; k++)); do
        engine=${cohort[(rotation+k)%${#cohort[@]}]}
        for variant in "${variants[@]}"; do
          node --conditions=ctk-source --stack-size=4000 "$1" "$engine" timed "$2" "$3" "$order" "$variant"
        done
      done
    done
  done > "$4"
' perf05 "$(dirname "$0")/06-compare.mjs" "$2" "$1" "$stem.jsonl"
