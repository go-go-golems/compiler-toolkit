#!/bin/bash
set -eu
s=$(realpath "$(dirname "$0")")
addr=127.0.0.1:$1
shift
sid=$(trace-repl open --addr "$addr")
for f in "$@"; do
  trace-repl eval --addr "$addr" --session "$sid" --arg "fn=\"$f\"" <"$s/08-sites.js" >"$s/../sources/$f.json"
done
