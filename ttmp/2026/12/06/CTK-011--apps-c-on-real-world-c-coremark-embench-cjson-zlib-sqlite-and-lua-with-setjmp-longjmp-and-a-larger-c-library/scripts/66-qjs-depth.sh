#!/usr/bin/env bash
# 66-qjs-depth.sh — how deep JavaScript recursion goes in a wasm32 qjs on one engine, before QuickJS throws
# InternalError (its check of the shadow stack) or the engine traps (its machine stack): runs 66-qjs-depth.js in a
# fresh directory. CTK-011 rung 8 (quickjs). Run from the repository.
#   66-qjs-depth.sh ENGINE MODULE LO HI STEP [JS-STACK-LIMIT]
#     ENGINE native (MODULE is the .so from 63-quickjs-timing.ts so), interp or rv32emu (MODULE is the .wasm);
#     JS-STACK-LIMIT is qjs's --stack-size (default: QuickJS's JS_DEFAULT_STACK_SIZE, 1 MiB)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
engine=${1:?ENGINE}; mod=$(realpath "${2:?MODULE}"); lo=${3:?LO}; hi=${4:?HI}; step=${5:?STEP}; lim=${6:-}
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
cp "$here/66-qjs-depth.js" "$d/depth.js"
args=(qjs); [ -n "$lim" ] && args+=(--stack-size "$lim"); args+=(depth.js "$lo" "$hi" "$step")
cd apps/c
case $engine in
native) (cd "$d" && "$OLDPWD/out/native/ctkc-wasi" --dir "$d" "$mod" "${args[@]}") 2>&1 | tail -2 || true ;;
interp | rv32emu)
  node --conditions=ctk-source --stack-size=4000 realworld/run.ts --child "$engine" "$mod" "$d" - '[]' "${args[@]}" 2>&1 | grep -E "^(ok|caught)|trap|exhausted|Error" | tail -2 || true ;;
*) echo "unknown engine $engine" >&2; exit 2 ;;
esac
