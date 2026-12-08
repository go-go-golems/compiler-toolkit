#!/usr/bin/env bash
# 18-uu-gates.sh — the correctness gates of a compiler-toolkit worktree, run on uu inside its synced copy (through
# 17-uu.sh): npm ci; the Go module cache for the wazero module (its spec test scripts are what spec/main.ts reads);
# `npm test` of every workspace (each runs its tests in both modes); then the WebAssembly spec suites v1 and v2 on
# every engine at once (interpreter, native, native --checked, rv32, rv32-emu). Logs in ~/ctk-uu/gates/<NAME>/.
#   17-uu.sh WORKTREE NAME bash ~/ctk-uu/scripts/18-uu-gates.sh NAME
set -uo pipefail
name=${1:?usage: $0 NAME}
out=$HOME/ctk-uu/gates/$name; rm -rf "$out"; mkdir -p "$out"
npm ci --no-audit --no-fund --loglevel=error > "$out/npm-ci.log" 2>&1 || { echo "npm ci failed"; tail -20 "$out/npm-ci.log"; exit 1; }
(cd apps/wasm/bench/wazero && GOFLAGS=-mod=mod GOPROXY=https://proxy.golang.org go mod download) > "$out/gomod.log" 2>&1 \
  || { echo "go mod download failed"; tail -5 "$out/gomod.log"; exit 1; }
npm test > "$out/test.log" 2>&1; t=$?
echo "npm test exit $t: $(grep -E '^ℹ (pass|fail) ' "$out/test.log" | paste -sd' ')"
cd apps/wasm
pids=()
for e in "" --native "--native --checked" --rv32 --rv32-emu; do
  f="$out/spec${e// /_}.log"
  node --conditions=ctk-source --stack-size=4000 src/spec/main.ts $e > "$f" 2>&1 &
  pids+=($!)
done
for p in "${pids[@]}"; do wait "$p"; done
for f in "$out"/spec*.log; do echo "${f##*/}: $(grep -E '^v[12]:' "$f" | cut -c1-90 | paste -sd' ')"; done
[ "$t" = 0 ]
