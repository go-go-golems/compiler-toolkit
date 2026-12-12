#!/usr/bin/env bash
# 12-v8-trace-repl.sh OUT — diary step 5: V8's view of corpus/inplace.js (trace-repl capture, node 22.23.5), and the
# query of TurboFan's last graphs (12-v8-query.js) → sources/v8-inplace-turbofan.json.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
out=$1 addr=127.0.0.1:3811
(cd "$here/../../../../../../apps/js/corpus" && trace-repl capture inplace.js --variant inplace --keep program -o "$out/tr")
trace-repl serve --archive "$out/tr" --addr $addr > "$out/tr-serve.log" 2>&1 &
srv=$!
for i in 1 2 3 4 5; do sid=$(trace-repl open --addr $addr 2>/dev/null) && break; sleep 1; done
trace-repl eval --addr $addr --session "$sid" < "$here/12-v8-query.js" > "$here/../sources/v8-inplace-turbofan.json"
kill $srv
