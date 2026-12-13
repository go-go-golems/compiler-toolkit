#!/usr/bin/env bash
set -euo pipefail
s=$(realpath "$(dirname "$0")")
addr=127.0.0.1:39244
sid=$(trace-repl open --addr "$addr")
trap 'trace-repl close --addr "$addr" --session "$sid" >/dev/null' EXIT
get() {
  local tag=${1##*.}
  trace-repl eval --addr "$addr" --session "$sid" --arg "fn=\"$1\"" --arg "variant=\"v-${tag,,}\"" \
    --arg "offsets=$2" < "$s/08-query.js" | python3 -c 'import sys,json; x=json.load(sys.stdin); assert x["ok"] and len(x["value"]["sites"])==len(json.loads(sys.argv[1])), x.get("error"); print(json.dumps(x["value"],indent=2))' "$2" > "$s/../sources/$1.json"
}
get flushSubtree '[250,254,257,262,269,273,280,283,307]'
get exports.createElement '[0,36,48,64,107,111,144,186,201]'
get retryNode '[64,81,112,121,125,135,145,1426]'
