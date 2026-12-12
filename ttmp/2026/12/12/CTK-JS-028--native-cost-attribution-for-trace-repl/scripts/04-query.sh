#!/bin/bash
# The CLI client only sends JavaScript. The modified server installs the query library.
set -eu
s=$(realpath "$(dirname "$0")")
addr=127.0.0.1:39238
sid=$(trace-repl open --addr "$addr")
trap 'trace-repl close --addr "$addr" --session "$sid" >/dev/null' EXIT
trace-repl eval --addr "$addr" --session "$sid" --arg 'fn="getChildFormatContext"' --arg 'offsets=[10,20]' <"$s/03-query.js"
