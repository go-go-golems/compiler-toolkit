#!/usr/bin/env bash
set -euo pipefail
stem=~/ctk-uu/results/"$1"
bash tools/uu/timed.sh "$stem" bash -ec '
  python3 "$1" "$2" "$3" > "$4"
' paired "$(dirname "$0")/41-measure.py" "$2" "$1" "$stem.jsonl"
