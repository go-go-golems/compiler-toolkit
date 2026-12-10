#!/usr/bin/env bash
# 03-two-variants.sh KERNEL N PROFILE FN… — a kernel at size N captured twice into one trace-repl archive with apps/js's
# ctk domain: without a profile and with PROFILE ($CTK_JS_PROFILE, which apps/js's `stages` reads); then
# 03-two-variants.js compares the functions FN… instruction by instruction. Output: JSON on stdout.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../../../../.." && pwd)
k=$1 n=$2 profile=$(cd "$(dirname "$3")" && pwd)/$(basename "$3"); shift 3
fns=$(printf '"%s",' "$@"); fns="[${fns%,}]"
work=$(mktemp -d); trap 'rm -rf "$work"; [ -n "${port:-}" ] && fuser -k $port/tcp >/dev/null 2>&1 || true' EXIT
cd "$work"
{ echo "const N = $n;"; cat "$repo/apps/js/bench/$k.js"; } > "$k.js"
trace-repl capture "$k.js" --domain ctk --ctk-js "$repo/apps/js" --variant "$k.static" -o cap > /dev/null
CTK_JS_PROFILE=$profile trace-repl capture "$k.js" --domain ctk --ctk-js "$repo/apps/js" --variant "$k.profile" --into cap > /dev/null
port=$((47000 + RANDOM % 1000))
trace-repl serve --archive cap --addr 127.0.0.1:$port > serve.log 2>&1 &
for _ in $(seq 40); do sid=$(trace-repl open --addr 127.0.0.1:$port 2>/dev/null) && break; sleep 0.5; done
{ echo "const K = \"$k\", FNS = $fns;"; cat "$here/03-two-variants.js"; } | trace-repl eval --addr 127.0.0.1:$port --session "$sid" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const r=JSON.parse(s);if(!r.ok){console.error(r.error);process.exit(1)}console.log(r.value)})'
