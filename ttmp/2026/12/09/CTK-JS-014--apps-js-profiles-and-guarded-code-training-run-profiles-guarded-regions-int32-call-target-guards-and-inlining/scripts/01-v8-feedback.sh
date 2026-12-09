#!/usr/bin/env bash
# 01-v8-feedback.sh — V8's feedback for the twelve kernels at their training sizes, through trace-repl (main's #55,
# apps/js/docs/trace-repl.md): each kernel's training program (tools/bench-js `bench.ts train` writes
# WORK/js/<kernel>-<train>.js) captured under node 22.23.5 into one archive, then every slot's feedback as JSON
# (01-v8-feedback.js), for 02-compare-feedback.ts.
#   01-v8-feedback.sh WORK OUT        e.g. 01-v8-feedback.sh tools/bench-js/out /tmp/xcheck
set -euo pipefail
work=$(cd "${1:?WORK}" && pwd); out=${2:?OUT}; here=$(cd "$(dirname "$0")" && pwd)
node22=${NODE22:-$(node --conditions=ctk-source -e "import('@go-go-golems/ctk-js').then(m => console.log(m.captureNode()))")}
mkdir -p "$out"; cd "$out"; rm -rf all
for k in fib-4 loop-100000 gcd-10000 collatz-1500 primes-1000 mandel-8 series-50000 strbuild-100 numstr-5000 closures-15000 trycatch-15000 strsearch-2500; do
  cp "$work/js/$k.js" .
  if [ -d all ]; then trace-repl capture "$k.js" --variant "${k%-*}" --node "$node22" --into all >/dev/null
  else trace-repl capture "$k.js" --variant "${k%-*}" --node "$node22" -o all >/dev/null; fi
done
port=${PORT:-3812}
trace-repl serve --archive all --addr 127.0.0.1:$port > serve.log 2>&1 &
server=$!
trap 'kill $server' EXIT
for _ in $(seq 40); do sid=$(trace-repl open --addr 127.0.0.1:$port 2>/dev/null) && break; sleep 0.5; done
trace-repl eval --addr 127.0.0.1:$port --session "$sid" < "$here/01-v8-feedback.js" > feedback.json
echo "$out/feedback.json"
