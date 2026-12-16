#!/usr/bin/env bash
set -euo pipefail
stem=~/ctk-uu/results/"$1"
bash tools/uu/timed.sh "$stem" bash -ec '
  cohort=(heap vm native)
  for ((order=0; order<${#cohort[@]}; order++)); do
    for ((k=0; k<${#cohort[@]}; k++)); do
      engine=${cohort[(order+k)%${#cohort[@]}]}
      node --conditions=ctk-source --stack-size=4000 "$1" "$engine" timed "$2" "$3" "$order"
    done
  done > "$4"
' perf05 "$(dirname "$0")/01-workload.mjs" "$2" "$1" "$stem.jsonl"
