#!/usr/bin/env bash
set -euo pipefail
stem=~/ctk-uu/results/"$1"
bash tools/uu/timed.sh "$stem" bash -ec '
  python3 "$1" "$2" "$3" > "$4"
' install "$(dirname "$0")/04-drive.py" "$1" "$2" "$stem.jsonl"
