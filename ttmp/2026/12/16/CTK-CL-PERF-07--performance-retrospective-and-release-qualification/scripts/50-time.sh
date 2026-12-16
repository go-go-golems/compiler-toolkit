#!/usr/bin/env bash
set -euo pipefail
stem=~/ctk-uu/results/"$1"
bash tools/uu/timed.sh "$stem" bash -ec '
  python3 -B "$1" "$2" measure all "$3" "$4" > "$5"
' service "$(dirname "$0")/50-drive.py" "$3" "$1" "$2" "$stem.jsonl"
