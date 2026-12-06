#!/usr/bin/env bash
# 26-goto-micro.sh — what one goto costs a function under ctk-c (CTK-014): 26-vm-nogoto.c and 26-vm-goto.c are the
# same bytecode interpreter (26-vm.inc), the second with one never-taken forward goto, which puts the function into
# ctk-c's basic-block scheme. Each is built by clang (wasm32 -O2) and by ctk-c, compiled by apps/wasm's x86-64 backend,
# and natively by clang -O2 (ctkc-ic: ctk-c with CTK_C_INLINE_COPY=32, the copy-inlining prototype); each is counted once under callgrind (15-count-driver.c, Ir in one bench_run(N) call).
# Run on uu from the root of a synced worktree:   bash SCRIPTS/26-goto-micro.sh WORK [N]   → WORK/counts.tsv
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); repo=$(cd "$here/../../../../../.." && pwd)
W=$(mkdir -p "${1:?WORK}" && cd "$1" && pwd); N=${2:-10}
n="node --conditions=ctk-source --stack-size=4000"
LLD=${RUST_LLD:-/usr/lib/llvm-18/bin/lld}
clang-18 -O1 -fno-optimize-sibling-calls -o "$W/count-driver" "$here/15-count-driver.c" -ldl
: > "$W/so.tsv"
for v in nogoto goto; do
  src=$here/26-vm-$v.c
  clang-18 --target=wasm32 -O2 -nostdlib -c "$src" -o "$W/$v.clang.o"
  $LLD -flavor wasm --no-entry --export=bench_run -o "$W/$v.clang.wasm" "$W/$v.clang.o"
  $n "$here/14-wasm-so.ts" ctkc "$src" "$W/$v.ctkc.wasm"
  CTK_C_INLINE_COPY=32 $n "$here/14-wasm-so.ts" ctkc "$src" "$W/$v.ctkc-ic.wasm"   # the inlineCopy prototype
  printf '%s\t%s\n' "$W/$v.clang.wasm" "$W/ours/$v.clang.so" "$W/$v.ctkc.wasm" "$W/ours/$v.ctkc.so" "$W/$v.ctkc-ic.wasm" "$W/ours/$v.ctkc-ic.so" >> "$W/so.tsv"
  clang-18 -O2 -fPIC -shared -nostdlib -fno-math-errno -Wl,-z,defs "$src" -o "$W/$v.native.so"
done
$n "$here/14-wasm-so.ts" so "$W/so.tsv"
: > "$W/counts.tsv"
for so in "$W"/ours/*.so "$W"/*.native.so; do
  case $so in */libctkwasm.so) continue ;; esac
  sum=$(valgrind --tool=callgrind --toggle-collect=ctk014_region --callgrind-out-file="$so.cg" "$W/count-driver" "$so" "$N" i32 2>/dev/null)
  ir=$(grep -E '^(summary|totals):' "$so.cg" | head -1 | awk '{print $2}')
  printf '%s\t%s\t%s\n' "$(basename "$so" .so)" "$ir" "$sum" | tee -a "$W/counts.tsv"
done
