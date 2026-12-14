#!/usr/bin/env bash
# Invoked by the ticket's timing family. Timed processes run only on uu.
set -eu
stem=~/ctk-uu/results/"$1"
script=02-cost.mjs
if [ "${4:-}" = "--census" ]; then script=04-census.mjs; fi
bash tools/uu/timed.sh "$stem" bash -ec '
  node --conditions=ctk-source --stack-size=4000 --expose-gc "$1" "$2" "$3" "$5" > "$4"
' measure "$(dirname "$0")/$script" "$2" "$3" "$stem.jsonl" "${4:-all}"
