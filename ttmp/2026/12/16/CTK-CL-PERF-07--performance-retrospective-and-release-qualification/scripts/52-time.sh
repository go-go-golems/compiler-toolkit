#!/usr/bin/env bash
set -euo pipefail
stem=~/ctk-uu/results/"$1"
bash tools/uu/timed.sh "$stem" bash -ec '
  python3 -B "$1" "$2" measure "$3" "$4" > "$5"
' heap "$(dirname "$0")/52-drive.py" "$3" "$1" "$2" "$stem.jsonl"
