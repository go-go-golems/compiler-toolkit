#!/bin/bash
# 70-bench-artefacts.sh DEST — the benchmark artefacts whose bytes must not change when the size macros of
# apps/wasm/bench/src/*.c get #ifndef guards (CTK-007 R3, diary 06):
#   DEST/out/        apps/wasm/bench/out after `node apps/wasm/bench/build.ts` (wasm, native .so, novec, selftest,
#                    bench-native, bench-wazero)
#   DEST/rv32/       each source compiled for the P4 with the firmware's flags (ESP-IDF 5.4.2's gcc 14.2, the flags of
#                    apps/wasm/p4/firmware's compile_commands.json for the bench objects), no -D; NAME.o is the object
#                    without its debug sections (objcopy --strip-debug: -ggdb's line table moves with the added
#                    #ifndef lines), NAME.text.dis its disassembly
#   DEST/sha256sums  a checksum of every file
# Compare two DESTs with: diff A/sha256sums B/sha256sums (and cmp per file).
set -euo pipefail
dest=$(realpath -m "$1")
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../../../../.." && pwd)
bench="$repo/apps/wasm/bench"
rm -rf "$dest"; mkdir -p "$dest/rv32"
(cd "$repo/apps/wasm" && node bench/build.ts >/dev/null 2>"$dest/build.log")
cp -a "$bench/out" "$dest/out"
source ~/esp/esp-idf-5.4.2/export.sh >/dev/null 2>&1
flags=(-march=rv32imafc_zicsr_zifencei_xesppie -mabi=ilp32f -ffunction-sections -fdata-sections -Wall -Werror=all
  -Wno-error=unused-function -Wno-error=unused-variable -Wno-error=unused-but-set-variable -Wno-error=deprecated-declarations
  -Wextra -Wno-unused-parameter -Wno-sign-compare -Wno-enum-conversion -gdwarf-4 -ggdb -O2 -fstrict-volatile-bitfields
  -fasynchronous-unwind-tables -fno-jump-tables -fno-tree-switch-conversion -std=gnu17
  -O2 -fno-data-sections -Wno-error=array-bounds -fno-tree-loop-distribute-patterns)
for f in "$bench"/src/*.c; do
  b=$(basename "$f" .c)
  (cd "$bench/src" && riscv32-esp-elf-gcc "${flags[@]}" -c "$b.c" -o "$dest/rv32/$b.g.o" 2>>"$dest/rv32.log")
  riscv32-esp-elf-objcopy --strip-debug "$dest/rv32/$b.g.o" "$dest/rv32/$b.o"
  rm "$dest/rv32/$b.g.o"
  riscv32-esp-elf-objdump -d "$dest/rv32/$b.o" | tail -n +3 > "$dest/rv32/$b.text.dis"
done
(cd "$dest" && find out rv32 -type f ! -name '*.log' | sort | xargs sha256sum > sha256sums)
wc -l < "$dest/sha256sums"
