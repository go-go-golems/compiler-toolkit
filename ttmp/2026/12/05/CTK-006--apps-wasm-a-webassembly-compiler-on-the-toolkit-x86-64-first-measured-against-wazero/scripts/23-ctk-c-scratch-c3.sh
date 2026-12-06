#!/usr/bin/env bash
# 23-ctk-c-scratch-c3.sh — run ctk-c of branch ctk-008/c after phase C3 from a scratch copy (as 17-ctk-c-scratch.sh,
# whose approach this follows), for a read-only worktree without node_modules.
#
# Since C3, ctk-c's CLI imports its fourth engine (src/rv32emu.ts), which loads apps/wasm's RV32 backend through the
# subpath export @go-go-golems/ctk-wasm/rv32 and with it packages/rv32. So, unlike script 17, the copy also holds
# packages/rv32, linked as @go-go-golems/rv32. On the first call it exports, with `git archive` at COMMIT, the root
# package.json, apps/c, apps/wasm's package.json and src/, packages/toolkit and packages/rv32 into DEST and links the
# three workspace packages as npm's workspaces would. Then:
#   - with ctk-c arguments, it runs ctk-c's CLI in DEST/apps/c (pass C files by absolute path);
#   - with `--passes JSON FILE.c MODE`, it runs 24-ctk-c-pass-listing.ts from this directory on DEST: FILE.c compiled
#     freestanding with opt.ts's PassOptions set to JSON (e.g. '{"cse":false}'), printed as MODE (wat or wir).
#
# usage: 23-ctk-c-scratch-c3.sh REPO COMMIT DEST [ctk-c arguments… | --passes JSON FILE.c MODE]
# e.g.   23-ctk-c-scratch-c3.sh …/compiler-toolkit-wt/c-report 376ac3e $SCRATCH/ctk3 /abs/f.c -nostdlib --wat
set -euo pipefail
repo=$1 commit=$2 dest=$3
shift 3
here=$(cd "$(dirname "$0")" && pwd)
if [ ! -d "$dest/apps/c" ]; then
  mkdir -p "$dest"
  git -C "$repo" archive "$commit" package.json apps/c apps/wasm/package.json apps/wasm/src packages/toolkit packages/rv32 |
    tar -x -C "$dest"
  mkdir -p "$dest/node_modules/@go-go-golems"
  ln -s ../../packages/toolkit "$dest/node_modules/@go-go-golems/compiler-toolkit"
  ln -s ../../apps/wasm "$dest/node_modules/@go-go-golems/ctk-wasm"
  ln -s ../../packages/rv32 "$dest/node_modules/@go-go-golems/rv32"
fi
if [ "${1:-}" = "--passes" ]; then
  exec node --conditions=ctk-source --stack-size=4000 "$here/24-ctk-c-pass-listing.ts" "$dest" "$2" "$3" "$4"
fi
cd "$dest/apps/c"
exec node --conditions=ctk-source --stack-size=4000 src/cli.ts "$@"
