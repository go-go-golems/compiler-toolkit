#!/usr/bin/env bash
set -eu
stem=~/ctk-uu/results/"$1"
bash tools/uu/timed.sh "$stem" bash -ec '
  for suite in "$1" "$2"; do
    node --conditions=ctk-source "$suite/20-timing.mjs" "$3"
  done > "$4"
' compare "$(dirname "$0")" "$3/scripts" "$2" "$stem.jsonl"
