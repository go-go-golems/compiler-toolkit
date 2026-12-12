#!/usr/bin/env bash
# 02-qjs-bytecode-dump.sh — a native QuickJS (gcc) built with DUMP_BYTECODE=65: prints each function's final bytecode
# and compute_stack_size's walk (pc, opcode, stack depth on entry, catch position). A reading aid for the guide; the
# build pipeline's own dump is apps/qjs's (phase A).
# usage: scripts/02-qjs-bytecode-dump.sh OUTDIR FILE.js
set -euo pipefail
OUT=${1:?out dir}; JS=${2:?script}
TP=${CTK_THIRD_PARTY:-$(dirname "$(pwd)")/_third_party}
Q=$TP/quickjs-2026-06-04/quickjs-2026-06-04
mkdir -p "$OUT"
[ -x "$OUT/qjs-dump65" ] || gcc -O1 -w -fwrapv -D_GNU_SOURCE -DCONFIG_VERSION='"2026-06-04"' -DDUMP_BYTECODE=65 -I"$Q" \
  -o "$OUT/qjs-dump65" "$Q/qjs.c" "$Q/quickjs.c" "$Q/dtoa.c" "$Q/libregexp.c" "$Q/libunicode.c" "$Q/cutils.c" \
  "$Q/quickjs-libc.c" "$TP/quickjs-native-gcc/.obj/repl.o" -lm -lpthread -ldl
"$OUT/qjs-dump65" "$JS"
