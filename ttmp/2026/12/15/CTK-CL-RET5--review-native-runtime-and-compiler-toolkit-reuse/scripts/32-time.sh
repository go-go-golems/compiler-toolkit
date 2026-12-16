#!/usr/bin/env bash
set -euo pipefail
stem=~/ctk-uu/results/"$1"
bash tools/uu/timed.sh "$stem" bash -ec '
  node --conditions=ctk-source --stack-size=4000 "$1" --timing "$2" > "$3"
' homes "$(dirname "$0")/32-compare.mjs" "$2" "$stem.jsonl"
