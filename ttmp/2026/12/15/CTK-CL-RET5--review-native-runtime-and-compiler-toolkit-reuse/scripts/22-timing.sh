#!/usr/bin/env bash
set -euo pipefail
stem=~/ctk-uu/results/"$1"
bash tools/uu/timed.sh "$stem" bash -ec '
  node --conditions=ctk-source --stack-size=4000 "$1" "$2" "$3" > "$4"
' snapshot "$(dirname "$0")/21-results.mjs" "$2" "$1" "$stem.jsonl"
