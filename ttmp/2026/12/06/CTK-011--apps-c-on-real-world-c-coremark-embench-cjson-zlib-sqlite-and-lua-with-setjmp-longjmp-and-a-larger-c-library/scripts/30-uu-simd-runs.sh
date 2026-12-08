#!/usr/bin/env bash
# 30-uu-simd-runs.sh — on uu, in a synced worktree (through 17-uu.sh): build apps/wasm's benchmarks (native, wasm, SIMD
# modules, our compiled modules) and time them N times (default 3) through 19-uu-timed.sh. The uu counterpart of
# 15-pve-bench-simd-runs.sh: no wazero engines (ended 2026-12-06), results in ~/ctk-uu/results/<LABEL>-<i>.json
# (outside the synced tree, which rsync --delete rewrites). The build runs on the throughput CPUs, the timed runs on
# the reserved one.
#   17-uu.sh ~/…/compiler-toolkit-wt/simd simd bash ~/ctk-uu/scripts/30-uu-simd-runs.sh LABEL [N]
set -euo pipefail
label=${1:?usage: $0 LABEL [N]}; n=${2:-3}
npm ci --no-audit --no-fund --loglevel=error
# bench/build.ts always builds the wazero harness, offline: fetch its modules (checked against go.sum) first
(cd apps/wasm/bench/wazero && GOFLAGS=-mod=mod GOPROXY=https://proxy.golang.org go mod download)
node apps/wasm/bench/build.ts
npm run -s bench:build -w apps/wasm
cd apps/wasm
for i in $(seq 1 "$n"); do
  echo "== run $i of $n, $(date +%T)"
  out=$HOME/ctk-uu/results/$label-$i
  bash ~/ctk-uu/scripts/19-uu-timed.sh "$out" node bench/run.ts --no-build --out "$out.json" \
    --engines native,native-novec --simd --extra ours=bench/out/ours --extra ours-checked=bench/out/ours-checked
done
echo "== done $(date +%T)"
