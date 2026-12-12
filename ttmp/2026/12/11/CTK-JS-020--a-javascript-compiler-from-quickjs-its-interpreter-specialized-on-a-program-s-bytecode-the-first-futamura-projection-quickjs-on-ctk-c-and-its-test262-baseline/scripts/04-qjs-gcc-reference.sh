#!/usr/bin/env bash
# 04-qjs-gcc-reference.sh — CTK-JS-020 build diary step 3: QuickJS built by gcc (native 64-bit, the computed-goto
# interpreter) from the same patched sources and apps/qjs's qjs-main.c, as the reference that tells QuickJS's own
# failures from ctk-c's. Then: (1) every corpus program's stdout, stderr and status through the ctk-c build and the gcc
# build, compared; (2) the ctk-c build's test262 failures re-run on the gcc build (05-test262-gcc-diff.ts).
#
#   usage: 04-qjs-gcc-reference.sh OUT [INTERP-RECORDS]     (OUT: a scratch directory; records from 06-test262-runs.sh)
set -euo pipefail
OUT=${1:?usage: $0 OUT [INTERP-RECORDS]}
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../../../../.." && pwd)
A=$REPO/apps/qjs
Q=${CTK_THIRD_PARTY:-$REPO/../_third_party}/quickjs-2026-06-04/quickjs-2026-06-04
mkdir -p "$OUT" && cd "$OUT"
rm -rf src && cp -r "$Q" src && (cd src && patch -s -p1 < "$A/quickjs/ctk-qjs.patch")
gcc -O1 -w -fwrapv -D_GNU_SOURCE -DCONFIG_VERSION='"2026-06-04"' -Isrc -I"$A/c" -o qjs-gcc \
  "$A/quickjs/quickjs-qjs.c" "$A/c/qjs-main.c" "$A/c/ctk-qjs-noimages.c" src/libregexp.c src/libunicode.c src/cutils.c src/dtoa.c src/quickjs-libc.c -lm -lpthread -ldl
echo "built $OUT/qjs-gcc"

# (1) the corpus, ctk-c's build (apps/qjs's cached build, through apps/wasm's WASI host) against gcc's
cd "$REPO/apps/js/corpus"
SO=$(ls -td "$A"/out/build/quickjs-*/qjs.so | head -1)
H=$REPO/apps/wasm/out/wasi/ctkc-wasi
G=$OUT/qjs-gcc
n=0; d=0
for f in *.js; do
  a=$("$H" --dir . "$SO" qjs "$f" 2>&1; echo "exit $?")
  b=$("$G" "$f" 2>&1; echo "exit $?")
  n=$((n+1)); if [ "$a" != "$b" ]; then d=$((d+1)); echo "DIFF $f"; fi
done
echo "$n programs, $d differ between ctk-c and gcc builds"

# (2) test262's interp failures on the gcc build
if [ -n "${2:-}" ]; then node --conditions=ctk-source "$HERE/05-test262-gcc-diff.ts" "$2" "$G"; fi
