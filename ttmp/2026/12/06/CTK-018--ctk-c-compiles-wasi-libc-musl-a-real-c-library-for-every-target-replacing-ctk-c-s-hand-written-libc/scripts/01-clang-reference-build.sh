#!/usr/bin/env bash
# 01-clang-reference-build.sh — wasi-libc built by clang from the same pinned source (design §8.4; a native build of a
# vetted release, allowed by the brief). Gives three things:
#   - build/compile_commands.json: the exact wasip1 source list and per-file flags, as wasi-libc's own CMake evaluates
#     them (scripts/02-source-list.ts turns it into apps/c's committed member list);
#   - the clang-built libc.a and friends, whose defined symbols are compared with ctk-c's archive;
#   - the clang sysroot (headers), for the real-world reference builds.
#
# Usage: 01-clang-reference-build.sh ARCHIVE OUT
#   ARCHIVE  the pinned wasi-libc-wasi-sdk-34.tar.gz (sha256 checked here too)
#   OUT      a new directory: OUT/src (a fresh extraction: CMake writes into its source tree), OUT/build
#
# Only the static library targets are built: nothing that downloads (compiler-rt, wasm-tools, wit-bindgen are
# ExternalProjects of the shared and component targets, never built here). At most -j4 (laptop rule).
set -euo pipefail
ARCHIVE=$1
OUT=$2
SHA=21bc47f96cf0eb535e532697dce4cdfdbc91f59223bdc00d8495d191888c5fe8
CC=${CLANG:-clang-18}
LLVM_BIN=${LLVM_BIN:-/usr/lib/llvm-18/bin}
JOBS=${JOBS:-4}

got=$(sha256sum "$ARCHIVE" | cut -d' ' -f1)
[ "$got" = "$SHA" ] || { echo "sha256 $got, expected $SHA" >&2; exit 1; }
[ ! -e "$OUT" ] || { echo "$OUT exists" >&2; exit 1; }
mkdir -p "$OUT/src"
tar -xzf "$ARCHIVE" -C "$OUT/src" --no-same-owner --no-same-permissions --strip-components=1
cmake -S "$OUT/src" -B "$OUT/build" -G Ninja \
  -DCMAKE_C_COMPILER="$CC" -DCMAKE_AR="$LLVM_BIN/llvm-ar" -DCMAKE_NM="$LLVM_BIN/llvm-nm" \
  -DCMAKE_RANLIB="$LLVM_BIN/llvm-ranlib" -DTARGET_TRIPLE=wasm32-wasip1 -DBUILD_SHARED=OFF \
  -DBINDINGS_TARGET=OFF -DCMAKE_EXPORT_COMPILE_COMMANDS=ON >"$OUT/cmake-configure.log" 2>&1
# The static archives of the sysroot (check-symbols reads every *.a and *.o of sysroot/lib except libsetjmp/libdl)
ninja -C "$OUT/build" -j "$JOBS" sysroot_inc \
  sysroot-c-static sysroot-c-printscan-long-double sysroot-c-printscan-no-floating-point \
  sysroot-wasi-emulated-signal-static sysroot-wasi-emulated-mman-static \
  sysroot-wasi-emulated-process-clocks-static sysroot-wasi-emulated-getpid-static \
  sysroot-startup-objects >"$OUT/ninja.log" 2>&1
ls -la "$OUT/build/sysroot/lib/wasm32-wasip1"
