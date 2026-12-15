#!/usr/bin/env bash
set -euo pipefail
stem=~/ctk-uu/results/"$1"
order=checked-first
if [[ "$1" == *-reverse ]]; then order=reverse; fi
bash tools/uu/timed.sh "$stem" bash -ec '
  node --conditions=ctk-source --stack-size=4000 "$1" "$2" "$4" > "$3"
' measure "$(dirname "$0")/strfast.mjs" "$2" "$stem.jsonl" "$order"
