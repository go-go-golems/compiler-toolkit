#!/bin/bash
# Run from repo root. CTK-JS-023 script 02 generated the pinned inputs.
set -eu
s=$(realpath "$(dirname "$0")")
old=$(realpath ttmp/2026/12/11/CTK-JS-023--*/scripts)
w=$s/work
mkdir -p "$w"
export TMPDIR=$w CTK_THIRD_PARTY=$old/pinned
cap=$w/$1
trace-repl capture "$old/pinned/react-ssr200.js" --variant v --keep program --turbo-filter "$1" -o "$cap"
CTK_JS_PROFILE=$old/pinned/react-ssr.json trace-repl capture "$old/pinned/react-ssr200.js" --domain ctk --ctk-js "$(realpath apps/js)" --ctk-node "$s/03-stages.sh" --variant c --into "$cap"
exec trace-repl serve --archive "$cap" --addr 127.0.0.1:39237
