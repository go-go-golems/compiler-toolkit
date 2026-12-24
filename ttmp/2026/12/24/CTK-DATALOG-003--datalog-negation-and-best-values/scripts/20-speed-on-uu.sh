#!/usr/bin/env bash
# examples/speed.ts under tools/uu/timed.sh, three times (../gate/56-datalog-speed.ts sends it):
#   20-speed-on-uu.sh items | measure LABEL COMMIT
set -euo pipefail
if [ "$1" = items ]; then echo datalog-speed; exit; fi
label=${2:?LABEL} commit=${3:?COMMIT} res=$HOME/ctk-uu/results
mkdir -p "$res/$label"; echo "commit $commit" > "$res/$label.md"; : > "$res/$label.state.txt"
for k in 1 2 3; do
  bash tools/uu/timed.sh "$res/$label/speed-$k" node --conditions=ctk-source apps/datalog/examples/speed.ts >> "$res/$label.md"
  cat "$res/$label/speed-$k.state.txt" >> "$res/$label.state.txt"
done
