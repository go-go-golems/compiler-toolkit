#!/usr/bin/env bash
# Invoked by the ticket's timing family. Timed processes run only on uu.
set -eu
stem=~/ctk-uu/results/"$1"
bash tools/uu/timed.sh "$stem" bash -ec '
  node --conditions=ctk-source --stack-size=4000 --expose-gc "$1" "$2" "$3" > "$4"
' measure "$(dirname "$0")/02-cost.mjs" "$2" "$3" "$stem.jsonl"
