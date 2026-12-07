#!/usr/bin/env bash
# 23-trace-doom-render.sh — clang 18's -O2 pipeline on doomgeneric's renderer (r_draw.c, r_segs.c, r_plane.c) captured
# with trace-repl (go-go-golems/trace-repl, the "LLVM debug JS API"), for riscv32 and wasm32, and the pass timelines of
# the hot functions (CTK-015 phase 4b, item 7): which LLVM passes remove what ctk-c's RV32 code still pays.
# The capture goes to OUT (default /tmp/p4b/trace/doom-render; not in git, about 4.4 MB); the tables to stdout.
# The headers are ESP-IDF's newlib (riscv32-esp-elf-gcc -print-sysroot); wasm32 needs -D__IEEE_LITTLE_ENDIAN with them.
#
#   23-trace-doom-render.sh DOOMGENERIC_DIR [OUT]
set -euo pipefail
D=${1:?doomgeneric source directory}; OUT=${2:-/tmp/p4b/trace/doom-render}
TR=${TRACE_REPL:-$HOME/go/bin/trace-repl}
set +u; source ~/esp/esp-idf-5.4.2/export.sh > /dev/null 2>&1; set -u
S=$(riscv32-esp-elf-gcc -print-sysroot)
FNS=R_DrawColumn,R_DrawSpan,R_RenderSegLoop,R_StoreWallRange,R_MapPlane
"$TR" capture "$D/r_draw.c" "$D/r_segs.c" "$D/r_plane.c" -f $FNS -t riscv32 -t wasm32 -O O2 --force -j 2 \
  --cflags "-w -D__IEEE_LITTLE_ENDIAN -DCMAP256=1 -DNORMALUNIX -DLINUX -D_DEFAULT_SOURCE -DDOOMGENERIC_RESX=320 -DDOOMGENERIC_RESY=200 -I$D -isystem $S/include" \
  -o "$OUT" > /dev/null 2>&1
for f in ${FNS//,/ }; do
  for phase in middle backend; do
    echo "## $f, riscv32-o2, $phase"
    "$TR" passes -a "$OUT" --variant riscv32-o2 -f "$f" --phase $phase --output-fields ordinal,pass,instructions,delta
  done
done
