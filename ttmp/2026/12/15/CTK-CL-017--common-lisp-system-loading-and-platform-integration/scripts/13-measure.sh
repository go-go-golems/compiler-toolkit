#!/usr/bin/env bash
set -euo pipefail
stem=~/ctk-uu/results/"$1"
root=~/ctk-uu/_third_party/"$3"
test -d "$root/flexi-streams/test"
bash tools/uu/timed.sh "$stem" bash -ec '
  node --conditions=ctk-source --stack-size=4000 "$1" "$2" measure "$3" > "$4"
' measure "$(dirname "$0")/13-transcodes.mjs" "$root" "$2" "$stem.jsonl"
