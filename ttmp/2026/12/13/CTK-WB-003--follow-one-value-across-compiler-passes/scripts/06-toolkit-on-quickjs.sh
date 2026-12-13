#!/usr/bin/env bash
# The toolkit's tests on QuickJS, which ctk-c compiles natively. From anywhere: scripts/06-toolkit-on-quickjs.sh
# quickjs-check.mjs calls $QJS BUNDLE.js, which is this script with an argument. CTK-011's script 64 did the same with
# the WASI host's former path.
set -euo pipefail
repo=$(cd "$(dirname "$0")/../../../../../.." && pwd)
module=$repo/apps/c/out/realworld/quickjs/qjs/ctkc.so
if [ $# -eq 1 ]; then
  exec "$repo/apps/wasm/out/wasi/ctkc-wasi" --dir "$(dirname "$1")" "$module" qjs --stack-size "${QJS_STACK:-57344}" "$(basename "$1")"
fi
cd "$repo"
[ -f "$module" ] || node --conditions=ctk-source --stack-size=4000 apps/c/realworld/realworld.ts run --engines native --no-reference --programs qjs --jobs 2 quickjs
cd packages/toolkit
QJS=$repo/${0#"$repo"/} node scripts/quickjs-check.mjs
