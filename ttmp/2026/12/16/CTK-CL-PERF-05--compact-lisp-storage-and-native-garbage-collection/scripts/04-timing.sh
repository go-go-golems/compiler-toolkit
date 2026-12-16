#!/usr/bin/env bash
set -euo pipefail
stem=~/ctk-uu/results/"$1"
bash tools/uu/timed.sh "$stem" bash -ec '
  for group in heap vm native; do
    cases=(plain scan)
    if [ "$group" = heap ]; then cases+=(batch); fi
    for ((order=0; order<${#cases[@]}; order++)); do
      for ((k=0; k<${#cases[@]}; k++)); do
        variant=${cases[(order+k)%${#cases[@]}]}
        node --conditions=ctk-source --stack-size=4000 "$1" "$group" "$variant" "$order" "$2" "$3"
      done
    done
  done > "$4"
' perf05 "$(dirname "$0")/04-native.mjs" "$2" "$1" "$stem.jsonl"
