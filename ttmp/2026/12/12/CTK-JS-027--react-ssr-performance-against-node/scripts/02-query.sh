#!/bin/bash
set -eu
s=$(realpath "$(dirname "$0")")
sid=$(trace-repl open --addr 127.0.0.1:39237)
trace-repl eval --addr 127.0.0.1:39237 --session "$sid" --arg "fn=\"$1\"" <"$(realpath ttmp/2026/12/11/CTK-JS-023--*/scripts/08-sites.js)" >"$s/../sources/$1.json"
