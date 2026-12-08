#!/usr/bin/env bash
# 02-c-to-ll.sh — CTK-015 spike: the real-world C programs (SQLite, Lua, QuickJS) as LLVM IR at -O0, whose control-flow
# graphs are the source's (goto, loops, switch, computed goto) with nothing optimized away. 03-ll-cfg-stats.ts reads
# them: how many functions a structurizer would have to handle with a dispatch (irreducible graphs), and how big they are.
#
#   02-c-to-ll.sh OUT_DIR [THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/_third_party]
#
# The sources are downloaded archives (CTK-011's pinned ones): treated as data. clang only parses them; nothing from
# their directories is run, and the output goes to OUT_DIR. QuickJS is compiled twice: with __EMSCRIPTEN__ (QuickJS's
# wasm32 configuration, which ctk-c and the CTK-011 reference build use: the interpreter loop is a switch) and natively
# (DIRECT_DISPATCH: computed goto, `indirectbr` in the IR).
set -euo pipefail
out=${1:?usage: 02-c-to-ll.sh OUT_DIR [THIRD_PARTY]}
tp=${2:-/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/_third_party}
mkdir -p "$out"
CL=(clang -O0 -S -emit-llvm -w -fno-discard-value-names)

sq="$tp/sqlite-3.54.1/0/sqlite-amalgamation-3540100"
[ -f "$sq/sqlite3.c" ] || sq=$(dirname "$(find "$tp/sqlite-3.54.1" -name sqlite3.c | head -1)")
"${CL[@]}" -DSQLITE_OS_OTHER=1 -DSQLITE_THREADSAFE=0 -DSQLITE_OMIT_LOAD_EXTENSION=1 "$sq/sqlite3.c" -o "$out/sqlite3.ll"

lua=$(dirname "$(find "$tp/lua-5.4.9" -name lvm.c | head -1)")
for f in "$lua"/*.c; do
  b=$(basename "$f" .c)
  case $b in lua | luac | onelua | ltests) continue ;; esac
  "${CL[@]}" "$f" -o "$out/lua-$b.ll"
done

qj=$(dirname "$(find "$tp/quickjs-2026-06-04" -name quickjs.c | head -1)")
"${CL[@]}" -D_GNU_SOURCE -DCONFIG_VERSION='"2026-06-04"' -D__EMSCRIPTEN__=1 -DCONFIG_STACK_CHECK=1 -I "$qj" "$qj/quickjs.c" -o "$out/quickjs-wasm32cfg.ll"
"${CL[@]}" -D_GNU_SOURCE -DCONFIG_VERSION='"2026-06-04"' -I "$qj" "$qj/quickjs.c" -o "$out/quickjs-native.ll"
for f in libregexp cutils dtoa; do
  "${CL[@]}" -D_GNU_SOURCE -I "$qj" "$qj/$f.c" -o "$out/quickjs-$f.ll"
done
ls -la "$out"
