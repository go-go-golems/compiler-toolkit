#!/usr/bin/env bash
set -euo pipefail
stem=~/ctk-uu/results/"$1"
bash tools/uu/timed.sh "$stem" bash -ec '
  node --conditions=ctk-source "$1" "$2" "$3" > "$4"
' measure "$(dirname "$0")/01-transport.mjs" "$2" "$1" "$stem.jsonl"
