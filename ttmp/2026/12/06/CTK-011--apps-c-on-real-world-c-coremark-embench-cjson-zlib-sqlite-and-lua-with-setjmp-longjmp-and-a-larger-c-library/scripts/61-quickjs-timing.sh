#!/usr/bin/env bash
# 61-quickjs-timing.sh — QuickJS's tests/microbench.js timed in four builds on uu, from a clean checkout (CTK-011
# rung 8; the user: "we do want native performance measurements"):
#   gcc     QuickJS's Makefile, gcc -O2 (its defaults: -fwrapv, computed goto), native x86-64
#   clang   the Makefile with CONFIG_CLANG=y, clang-18 -O2, native x86-64
#   ref     clang-18 --target=wasm32 -O2 with ctk-c's C library (the harness's reference build), compiled to x86-64 by
#           apps/wasm's backend and run by ctk-c's WASI host
#   ctkc    ctk-c -O1, compiled and run the same way
# The two wasm32 builds compile quickjs.c through realworld/quickjs/quickjs-wasm32.c (DIRECT_DISPATCH 0, no atomics);
# the native ones as the Makefile has it. Ratios are against gcc. Steps: (1) sync the worktree to ~/ctk-uu/NAME and
# build there (62 build: npm ci, the pinned release fetched and checked, the native builds in fresh copies under
# $CTK_THIRD_PARTY, the wasm32 builds by realworld.ts build, their shared objects); (2) the timed runs through
# 19-uu-timed.sh (one lock, CPU 15 of the reserved L3 group): REPS rounds, each running the four builds in turn on
# `qjs --std tests/microbench.js` in a fresh directory; (3) 63-quickjs-timing.ts json: wall times, microbench's
# per-test times, medians, ratios. Never run timing anywhere but uu.
#   61-quickjs-timing.sh WORKTREE [REPS]     (REPS default 3; NAME quickjs-timing; results in ~/ctk-uu/results/)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
UU=${UU:-manuel@uu.local}
wt=${1:?usage: $0 WORKTREE [REPS]}; reps=${2:-3}; name=quickjs-timing
stamp=$(date +%Y%m%d-%H%M%S)
res="ctk-uu/results/quickjs-timing-$stamp"
"$here/17-uu.sh" "$wt" "$name" bash "/home/${UU%%@*}/ctk-uu/scripts/62-quickjs-timing.sh" build
NO_SYNC=1 "$here/17-uu.sh" "$wt" "$name" bash "/home/${UU%%@*}/ctk-uu/scripts/19-uu-timed.sh" "/home/${UU%%@*}/$res" \
  bash "/home/${UU%%@*}/ctk-uu/scripts/62-quickjs-timing.sh" run "/home/${UU%%@*}/$res" "$reps"
NO_SYNC=1 "$here/17-uu.sh" "$wt" "$name" node --conditions=ctk-source --stack-size=4000 \
  "/home/${UU%%@*}/ctk-uu/scripts/63-quickjs-timing.ts" json "/home/${UU%%@*}/$res" | tee "${OUT:-.}/quickjs-timing-$stamp.json"
