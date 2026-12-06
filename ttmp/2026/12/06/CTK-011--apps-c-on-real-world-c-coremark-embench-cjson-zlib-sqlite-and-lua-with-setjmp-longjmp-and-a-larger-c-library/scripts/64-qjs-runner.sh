#!/usr/bin/env bash
# 64-qjs-runner.sh — a QJS runner for the toolkit's scripts/quickjs-check.mjs (CTK-011 rung 8, toward rung 15): the
# toolkit's tests, bundled into plain scripts by that script, run by the QuickJS that ctk-c built (the harness's
# qjs, realworld/quickjs), on one of our engines. quickjs-check.mjs calls `$QJS BUNDLE.js`; the bundle's directory
# becomes the WASI root and qjs runs the bundle by its name there. QJS_STACK (bytes), as for gb-riscv32's runner,
# becomes qjs's --stack-size.
#   QJS_ENGINE=native|interp|rv32emu QJS_MODULE=… [QJS_STACK=57344] QJS=…/64-qjs-runner.sh \
#     node packages/toolkit/scripts/quickjs-check.mjs [tests…]
#   QJS_MODULE: the harness's build, out/realworld/quickjs/qjs/ctkc.so for native, ctkc.wasm for interp and rv32emu
set -euo pipefail
repo=$(cd "$(dirname "$0")/../../../../../.." && pwd)
[ -f "$repo/apps/c/realworld/run.ts" ] || repo=${CTK_REPO:?set CTK_REPO to the repository}
js=${1:?usage: QJS_MODULE=… $0 BUNDLE.js}
dir=$(cd "$(dirname "$js")" && pwd); base=$(basename "$js")
module=${QJS_MODULE:?QJS_MODULE: the qjs module (.so for native, .wasm otherwise)}
stack=(); [ -n "${QJS_STACK:-}" ] && stack=(--stack-size "$QJS_STACK")
case ${QJS_ENGINE:-native} in
native)
  host=$repo/apps/c/out/native/ctkc-wasi
  exec "$host" --dir "$dir" "$module" qjs "${stack[@]}" "$base" ;;
interp | rv32emu)
  exec node --conditions=ctk-source --stack-size=4000 "$repo/apps/c/realworld/run.ts" --child "$QJS_ENGINE" "$module" \
    "$dir" - '[]' qjs "${stack[@]}" "$base" ;;
*) echo "QJS_ENGINE: native, interp or rv32emu" >&2; exit 2 ;;
esac
