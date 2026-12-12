#!/usr/bin/env bash
# 06-front-example.sh — the report's worked example (design doc §10.2, the vault report §4): sum's bytecode from our
# front end and from V8 (the diagnostic diff), and the program checked against node on ign. Ours is 71
# instructions in 14 registers, V8's 64 in 13.
#   scripts/06-front-example.sh
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(git -C "$HERE" rev-parse --show-toplevel)
EX="$HERE/../sources/example-sum.js"
cd "$ROOT/apps/js"
echo "== ours"; npm run -s js -- bytecode "$EX" sum
echo "== V8"; npm run -s js -- bytecode "$EX" sum --v8
echo "== run --check (ign)"; npm run -s js -- run "$EX" --check
