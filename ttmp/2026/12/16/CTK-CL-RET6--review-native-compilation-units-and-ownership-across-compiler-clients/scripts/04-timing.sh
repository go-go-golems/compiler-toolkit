#!/usr/bin/env bash
set -euo pipefail
stem=~/ctk-uu/results/"$1"
bash tools/uu/timed.sh "$stem" bash -ec '
  python3 "$1" "$2" measure "$3" "$4" > "$5"
' runs "$(dirname "$0")/04-measure.py" "$3" "$1" "$2" "$stem.jsonl"
