#!/bin/bash
# 01-adversarial-v8.sh OUT_DIR — what V8 does when a speculation of its optimized code stops holding: each program of
# sources/adversarial/ (a prototype method reassigned, a Double field given a string, maps changed, a dictionary made,
# a prototype replaced, a getter and a setter installed on prototypes, a store through an alias) changes the objects
# between two calls of a hot loop's function and in the middle of the loop. Each runs under node 22.23.5 with N =
# 200000: once captured by trace-repl (its compile and deopt events dumped: code thrown away eagerly, at a failed
# check, or lazily), once with --trace-deopt (V8's own lines that mark dependent code for deoptimization, with the
# dependency group that the change invalidated). Writes sources/adversarial/<name>.v8.txt. Needs trace-repl on PATH
# (~/go/bin) and node 22.23.5 at ~/.cache/ctk-js/.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); src=$(cd "$here/../sources/adversarial" && pwd)
out=${1:?OUT_DIR}; mkdir -p "$out"; out=$(cd "$out" && pwd); cd "$out"
export PATH=$HOME/go/bin:$PATH
node22=$HOME/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node
port=4061
rows() { "$node22" -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const r=JSON.parse(s);if(!r.ok){console.log(s);return}for(const x of r.value)console.log(Object.values(x).map(v=>v===null?"-":v).join(" | "))})'; }
for js in "$src"/*.js; do
  k=$(basename "$js" .js)
  (echo "const N = 200000;"; cat "$js") > "$k.js"
  rm -rf "cap-$k"
  trace-repl capture "$k.js" --variant "$k" --keep program -o "cap-$k" > "cap-$k.log" 2>&1
  trace-repl serve --archive "cap-$k" --addr 127.0.0.1:$port > "serve-$k.log" 2>&1 & pid=$!
  sleep 2
  sid=$(trace-repl open --addr 127.0.0.1:$port)
  {
    echo "# $k: node 22.23.5 (V8 12.4.254.21), N = 200000"
    echo "## output"; "$node22" "$k.js"
    echo "## compiles (trace-repl): function | compile | osr | reason"
    trace-repl eval --addr 127.0.0.1:$port --session "$sid" --code "q.run(a.variant(\"$k\").events(\"compile\").select(\"function\",\"compile\",\"osr\",\"reason\"),{maxRows:200}).rows.filter(r=>r.reason)" | rows
    echo "## deopts (trace-repl): function | compile | type | site function | offset | bytecode | reason"
    trace-repl eval --addr 127.0.0.1:$port --session "$sid" --code "q.run(a.variant(\"$k\").events(\"deopt\").select(\"function\",\"compile\",\"type\",\"site.function\",\"site.offset\",\"site.text\",\"reason\"),{maxRows:200}).rows" | rows
    echo "## node --trace-deopt: code marked for deoptimization by a dependency, and the deopts with their reasons"
    "$node22" --trace-deopt "$k.js" 2>&1 | grep -E "marking dependent code|bailout \(kind|reason:" | sed -E 's/0x[0-9a-f]+/0x…/g' | head -40
  } > "$src/$k.v8.txt" 2>&1
  kill $pid; wait $pid 2>/dev/null || true
  port=$((port + 1))
  echo "$k: $(grep -c 'marking dependent code' "$src/$k.v8.txt" || true) dependency invalidations, $(grep -c 'deopt-' "$src/$k.v8.txt" || true) deopt events"
done
