#!/bin/bash
# Run from the compiler root with the CTK-JS-028 trace-repl checkout as $1.
set -eu
s=$(realpath "$(dirname "$0")")
pin=$(realpath ttmp/2026/12/11/CTK-JS-023--*/scripts/pinned)
previous=$(realpath ttmp/2026/12/12/CTK-JS-028--*/scripts/work/react)
app=$(realpath apps/js)
mkdir -p "$s/work"
export TMPDIR=$s/work CTK_THIRD_PARTY=$pin GOWORK=off
cap=$s/work/compare
test ! -e "$cap"
cp -R "$previous" "$cap"
cd "$1"
CTK_JS_PROFILE=$pin/react-ssr.json go run ./cmd/trace-repl capture "$pin/react-ssr6.js" --domain ctk --ctk-js "$app" --ctk-node "$s/02-node.sh" --ctk-native-costs --variant after --into "$cap"
exec go run ./cmd/trace-repl serve --archive "$cap" --addr 127.0.0.1:39239
