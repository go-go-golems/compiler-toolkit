#!/usr/bin/env bash
# 17-ctk-c-scratch.sh — run ctk-c (apps/c of branch ctk-008/c) from a scratch copy, so that a read-only worktree
# without node_modules needs neither `npm ci` nor any change.
#
# On the first call it exports, with `git archive` at COMMIT, the root package.json, apps/c, apps/wasm's package.json
# and src/, and packages/toolkit into DEST, and links the two workspace packages the way npm's workspaces would
# (DEST/node_modules/@go-go-golems/{compiler-toolkit,ctk-wasm}). The links are relative, so node resolves the real
# paths outside node_modules and strips the TypeScript types itself. Then it runs ctk-c's CLI with the remaining
# arguments (pass C files by absolute path: the CLI runs in DEST/apps/c).
#
# usage: 17-ctk-c-scratch.sh REPO COMMIT DEST [ctk-c arguments…]
# e.g.   17-ctk-c-scratch.sh …/compiler-toolkit-wt/c-report 088134c $SCRATCH/ctk /abs/path/f.c -nostdlib --wat
set -euo pipefail
repo=$1 commit=$2 dest=$3
shift 3
if [ ! -d "$dest/apps/c" ]; then
  mkdir -p "$dest"
  git -C "$repo" archive "$commit" package.json apps/c apps/wasm/package.json apps/wasm/src packages/toolkit |
    tar -x -C "$dest"
  mkdir -p "$dest/node_modules/@go-go-golems"
  ln -s ../../packages/toolkit "$dest/node_modules/@go-go-golems/compiler-toolkit"
  ln -s ../../apps/wasm "$dest/node_modules/@go-go-golems/ctk-wasm"
fi
cd "$dest/apps/c"
exec node --conditions=ctk-source --stack-size=4000 src/cli.ts "$@"
