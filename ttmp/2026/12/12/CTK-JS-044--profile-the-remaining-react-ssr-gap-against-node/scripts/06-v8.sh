#!/usr/bin/env bash
# Append filtered V8 runs of the same program to the CTK archive.
set -euo pipefail
s=$(realpath "$(dirname "$0")")
w=$s/work
export TMPDIR=$w GOWORK=off
cd "$1"
shift
for fn in "$@"; do
  tag=${fn##*.}
  go run ./cmd/trace-repl capture "$w/react-ssr200.js" --domain v8 --node "$s/06-node.sh" --keep program \
    --variant "v-${tag,,}" --turbo-filter "$fn" --into "$w/capture"
done
