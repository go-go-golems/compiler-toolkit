#!/bin/bash
# From the worktree root, batch bash .../17-v8-switch.sh
set -eu
s=$(realpath "$(dirname "$0")")
p=$(realpath ttmp/2026/12/11/CTK-JS-023--*/scripts/pinned)
w=$s/work/v8-switch
mkdir -p "$s/work"
mkdir "$w"
cd "$w"
export TMPDIR=$w
/home/manuel/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node \
  --trace-turbo --trace-turbo-filter=renderElement --trace-opt --trace-deopt \
  "$p/react-ssr200.js" > events.txt
grep -E 'renderElement|^51078 ' events.txt
grep -Fxq '51078 891038458' events.txt
