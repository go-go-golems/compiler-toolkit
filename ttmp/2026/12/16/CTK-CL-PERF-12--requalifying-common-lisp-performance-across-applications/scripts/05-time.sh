#!/usr/bin/env bash
set -euo pipefail
stem=~/ctk-uu/results/"$1"
label=$1
commit=$2
shift 2
bash tools/uu/timed.sh "$stem" bash -ec '
  out=$1
  shift
  python3 -B "$@" > "$out"
' study "$stem.jsonl" "$@" "$label" "$commit"
