#!/usr/bin/env bash
set -euo pipefail
runner="$(dirname "$0")/runner.py"
if [ "$1" = probe ]; then
  exec python3 -B "$runner" probe "$2" "$3" "$4" "$3"
fi
stem=~/ctk-uu/results/"$1"
bash tools/uu/timed.sh "$stem" bash -ec '
  python3 -B "$1" measure "$2" "$3" "$5" "$6" > "$4"
' allocation "$runner" "$1" "$2" "$stem.jsonl" "$3" "$4"
