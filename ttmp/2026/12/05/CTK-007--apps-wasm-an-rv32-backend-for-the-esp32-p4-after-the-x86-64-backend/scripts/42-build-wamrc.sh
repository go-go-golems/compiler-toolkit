#!/usr/bin/env bash
# CTK-007 R0: builds wamrc (WAMR 2.4.6's AOT compiler) against the system LLVM 18, as done on 2026-12-05 (diary 04,
# Step 5). Waits while an x86-64 timing session runs (marker file or timing processes).
#   ttmp/.../scripts/42-build-wamrc.sh [WAMR_ROOT]
set -euo pipefail
WAMR_ROOT=${1:-$HOME/code/wesen/go-go-golems/compiler-toolkit-wt/_third_party/wamr-2.4.6}
until [ ! -e ~/.cache/ctk-timing.active ] && ! pgrep -f 'bench/[r]un.ts|bench-[n]ative|bench-[w]azero' >/dev/null; do
  echo "timing session active; waiting" >&2; sleep 15
done
mkdir -p "$WAMR_ROOT/wamr-compiler/build"
cd "$WAMR_ROOT/wamr-compiler/build"
nice -n 10 cmake .. -G Ninja -DWAMR_BUILD_WITH_CUSTOM_LLVM=1 -DLLVM_DIR=/usr/lib/llvm-18/lib/cmake/llvm \
  -DCMAKE_BUILD_TYPE=Release
nice -n 10 ninja -j4
./wamrc --version
