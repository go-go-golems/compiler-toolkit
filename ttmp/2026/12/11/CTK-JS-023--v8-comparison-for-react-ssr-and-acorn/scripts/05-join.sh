#!/bin/bash
set -eu
s=$(realpath "$(dirname "$0")")
w=$s/pinned
export TMPDIR=$w CTK_THIRD_PARTY=$w
k=$1
filter=$2
name=$3
addr=127.0.0.1:$4
trace-repl capture "$w/$k.js" --variant v --keep program --turbo-filter "$filter" -o "$w/cap-$k-$filter"
CTK_JS_PROFILE=$w/$name.json trace-repl capture "$w/$k.js" --domain ctk --ctk-js "$(realpath apps/js)" --ctk-node "$s/04-stage-node.sh" --variant c --into "$w/cap-$k-$filter"
exec trace-repl serve --archive "$w/cap-$k-$filter" --addr "$addr"
