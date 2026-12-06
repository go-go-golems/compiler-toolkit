#!/usr/bin/env bash
# 15-pve-bench-simd-runs.sh — inside the ctk-bench VM, in a synced worktree (through 12-pve-bench.sh): build the
# benchmarks (native, wasm, SIMD modules, the wazero harness, our compiled modules) and time them N times (default 3)
# with 13-pve-bench-timed.sh, as CTK-009's 50-simd-timing.sh does on the laptop (without the ctkc column).
# No wazero engines: on 2026-12-06 the user ended the comparison with wazero ("we can stop with the wazero at this
# point"). The build still makes the wazero harness (bench/build.ts always does), which costs a few seconds.
# Results go to ~/ctk/results/<LABEL>-<i>.json, outside the synced tree (rsync --delete would remove them there).
#   12-pve-bench.sh ~/…/compiler-toolkit-wt/simd simd bash ~/ctk/scripts/15-pve-bench-simd-runs.sh LABEL [N]
set -euo pipefail
label=${1:?usage: $0 LABEL [N]}; n=${2:-3}
npm ci --no-audit --no-fund --loglevel=error
# the wazero harness builds offline (GOPROXY=off, bench/README.md): fetch its modules into the cache first, checked
# against wazero/go.sum
(cd apps/wasm/bench/wazero && GOFLAGS=-mod=mod GOPROXY=https://proxy.golang.org go mod download)
node apps/wasm/bench/build.ts
npm run -s bench:build -w apps/wasm
for i in $(seq 1 "$n"); do
  echo "== run $i of $n, $(date +%T)"
  bash ~/ctk/scripts/13-pve-bench-timed.sh "$HOME/ctk/results/$label-$i.json" --engines native,native-novec --simd \
    --extra ours=bench/out/ours --extra ours-checked=bench/out/ours-checked
done
echo "== done $(date +%T)"
