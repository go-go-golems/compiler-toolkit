#!/usr/bin/env bash
# 03-trace-capture.sh — a trace-repl capture of one program under V8 (node 22.23.5's tracing flags; not a timing) and
# through two apps/js checkouts, compared per instruction with 02-trace-compare.js (apps/js/docs/trace-repl.md §5, §8).
#   03-trace-capture.sh PROGRAM.js MAIN_APPS_JS BRANCH_APPS_JS OUT_DIR PORT FUNCTION…
# CTK-JS-013 ran it on mandel-900.js (the trace-repl fixture), gcd with N = 20000 and collatz with N = 3000 (the
# benchmark kernels with a larger N, so that TurboFan optimizes them), main at 82502c2 and this branch.
set -euo pipefail
prog=${1:?PROGRAM.js}; main=${2:?MAIN apps/js}; branch=${3:?BRANCH apps/js}; out=${4:?OUT_DIR}; port=${5:?PORT}; shift 5
name=$(basename "$prog" .js)
here=$(cd "$(dirname "$0")" && pwd)
cd "$(dirname "$prog")"
rm -rf "$out"
trace-repl capture "$name.js" --variant "$name" --keep program -o "$out" > /dev/null
trace-repl capture "$name.js" --domain ctk --ctk-js "$main" --variant "$name.main" --into "$out" > /dev/null
trace-repl capture "$name.js" --domain ctk --ctk-js "$branch" --variant "$name.branch" --into "$out" > /dev/null
trace-repl serve --archive "$out" --addr "127.0.0.1:$port" > "$out.serve.log" 2>&1 &
server=$!
trap 'kill $server' EXIT
until sid=$(trace-repl open --addr "127.0.0.1:$port" 2> /dev/null); do sleep 1; done
for fn in "$@"; do
  echo "== $name $fn"
  trace-repl eval --addr "127.0.0.1:$port" --session "$sid" --arg v8="\"$name\"" --arg fn="\"$fn\"" \
    --arg left="\"$name.main\"" --arg right="\"$name.branch\"" < "$here/02-trace-compare.js"
done
