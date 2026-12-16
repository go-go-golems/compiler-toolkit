#!/usr/bin/env bash
set -euo pipefail
stem=~/ctk-uu/results/"$1"
bash tools/uu/timed.sh "$stem" bash -ec '
  python3 "$1" "$2" "$3" "$4" > "$5"
' products "$(dirname "$0")/02-run.py" "$3" "$1" "$2" "$stem.jsonl"
