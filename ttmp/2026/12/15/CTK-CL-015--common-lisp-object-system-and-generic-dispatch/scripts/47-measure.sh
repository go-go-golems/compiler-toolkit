#!/usr/bin/env bash
set -euo pipefail
stem=~/ctk-uu/results/"$1"
policy=last
case "$1" in *-two*) policy=two ;; *-direct*) policy=direct ;; esac
bash tools/uu/timed.sh "$stem" bash -ec '
  python3 "$1" "$2" "$3" "$4" > "$5"
' measure "$(dirname "$0")/47-compare.py" "$2" "$1" "$policy" "$stem.jsonl"
