#!/bin/bash
# From compiler-toolkit, batch bash .../01-capture.sh /path/to/trace-repl
set -eu
s=$(realpath "$(dirname "$0")")
old=$(realpath ttmp/2026/12/11/CTK-JS-023--*/scripts)
app=$(realpath apps/js)
w=$s/work
mkdir -p "$w"
export TMPDIR=$w CTK_THIRD_PARTY=$old/pinned GOWORK=off
file=$old/pinned/react-ssr6.js
cd "$1"
go run ./cmd/trace-repl capture "$file" --variant v --keep program --turbo-filter getChildFormatContext -o "$w/react"
CTK_JS_PROFILE=$old/pinned/react-ssr.json go run ./cmd/trace-repl capture "$file" --domain ctk --ctk-js "$app" --ctk-node "$s/02-node.sh" --ctk-native-costs --variant c --into "$w/react"
exec go run ./cmd/trace-repl serve --archive "$w/react" --addr 127.0.0.1:39238
