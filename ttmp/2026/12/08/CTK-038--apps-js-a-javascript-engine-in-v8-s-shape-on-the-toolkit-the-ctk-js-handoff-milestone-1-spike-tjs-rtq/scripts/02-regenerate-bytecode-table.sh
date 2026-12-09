#!/usr/bin/env bash
# 02-regenerate-bytecode-table.sh — guide §10.4 task 2: regenerate apps/js/src/bytecodes.ts from V8's own
# src/interpreter/bytecodes.h at the tag the table is for, and diff it against the committed file. Fetches the one file
# from GitHub at the tag (not a clone of V8), into a cache outside the repository; prints the header's sha256, then the
# diff (empty when the table is V8's). Run from the repository root.
set -euo pipefail
TAG=12.4.254.21
CACHE=${CTK_JS_V8_CACHE:-$HOME/.cache/ctk-js/v8-$TAG}
mkdir -p "$CACHE"
[ -s "$CACHE/bytecodes.h" ] || curl -sfL -o "$CACHE/bytecodes.h" "https://raw.githubusercontent.com/v8/v8/$TAG/src/interpreter/bytecodes.h"
sha256sum "$CACHE/bytecodes.h"
node apps/js/tools/gen-bytecodes.mjs "$CACHE/bytecodes.h" "$TAG" | diff - apps/js/src/bytecodes.ts && echo "no difference: apps/js/src/bytecodes.ts is V8 $TAG's table"
