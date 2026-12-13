#!/usr/bin/env bash
set -eu
stem="$HOME/ctk-uu/results/$1"
bash tools/uu/timed.sh "$stem" bash -ec '
  # 2 MiB covers Node’s default JS stack twice. A million ordinary x64
  # calls would need over 8 MiB just to store their return addresses.
  ulimit -s 2048
  node --conditions=ctk-source "$1" "$2" > "$3"
' measure "$(dirname "$0")/02-measure.mjs" "$2" "$stem.jsonl"
