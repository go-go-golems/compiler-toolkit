#!/usr/bin/env bash
set -euo pipefail
stem=~/ctk-uu/results/"$1"
bash tools/uu/timed.sh "$stem" bash -ec '
  python3 -B "$1" "$2" "$3" > "$4"
' returns "$(dirname "$0")/05-paired.py" "$2" "$1" "$stem.jsonl"
