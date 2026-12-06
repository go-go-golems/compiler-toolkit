#!/usr/bin/env bash
# 11-pve-vec-runs.sh — CTK-013's timing on the ctk-bench VM (pve; 1 vCPU pinned to host core 3), the way CTK-011's
# 15-pve-bench-simd-runs.sh times CTK-009: inside the VM, in this branch's tree synced as ~/ctk/vec, under the VM's one
# lock (12-pve-bench.sh takes it). It builds the benchmarks (native, wasm, SIMD modules) and three compilations of
# them by this branch: V1 (the branch with --no-vectorize, which gives V1's code: every .s file equal, diary Step 8),
# V2, and ctk-c's modules (copied to ~/ctk/vec-inputs/ctkc-wasm, from 08-ctkc-modules.ts wasm) with and without the
# vectorizer; then N timed runs (default 3) with CTK-011's 13-pve-bench-timed.sh. Engines: native, native-novec and
# ours as --extra; no wazero (the user ended that comparison on 2026-12-06). The base compiler's numbers (aa55305 has
# the compiler of ctk-009/simd, 6e2c1e7) come from the coordinator's runs of ctk-009/simd on the same VM.
# Builds go to ~/ctk/vec-build, results to ~/ctk/results/<LABEL>-<i>.json: both outside the synced tree.
#   from the laptop: scp this script and 08-ctkc-modules.ts to the VM's ~/ctk/vec-scripts/, the ctk-c modules to
#   ~/ctk/vec-inputs/ctkc-wasm/, then
#   CTK-011/scripts/12-pve-bench.sh WORKTREE vec bash ~/ctk/vec-scripts/11-pve-vec-runs.sh LABEL [N]
# Environment: NOBUILD=1 reuses ~/ctk/vec-build; RUNS="3" times only those run numbers (a run that was cut short);
# BASE=DIR also times the base compiler's builds DIR/ours and DIR/ours-checked (copied to ~/ctk/vec-build/base first)
# as engines base and base-checked: the coordinator's ~/ctk/simd tree of ctk-009/simd, whose apps/wasm/src and
# packages/toolkit/src hash the same as aa55305's (diary Step 10).
# Ran twice on pve (runs 1 and 2 kept in various/timing/pve-record; run 3 was cut short, diary Step 10); the
# ticket's numbers come from its uu counterpart, 13-uu-vec-runs.sh.
set -euo pipefail
label=${1:?usage: $0 LABEL [N]}; n=${2:-3}
here=$(cd "$(dirname "$0")" && pwd)
B=$HOME/ctk/vec-build
if [ -z "${NOBUILD:-}" ]; then
npm ci --no-audit --no-fund --loglevel=error
# bench/build.ts always builds the wazero harness, offline: fill the module cache first (as 15-pve-bench-simd-runs.sh)
(cd apps/wasm/bench/wazero && GOFLAGS=-mod=mod GOPROXY=https://proxy.golang.org go mod download)
node apps/wasm/bench/build.ts
rm -rf "$B" && mkdir -p "$B/v1" "$B/v2"
(cd apps/wasm && node --conditions=ctk-source --stack-size=4000 src/native/bench.ts --no-vectorize)
cp -r apps/wasm/bench/out/ours apps/wasm/bench/out/ours-checked "$B/v1/"
(cd apps/wasm && node --conditions=ctk-source --stack-size=4000 src/native/bench.ts)
cp -r apps/wasm/bench/out/ours apps/wasm/bench/out/ours-checked "$B/v2/"
CTK_REPO=$PWD node --conditions=ctk-source "$here/08-ctkc-modules.ts" so "$HOME/ctk/vec-inputs/ctkc-wasm" "$B/ctkc-v1" --no-vectorize
CTK_REPO=$PWD node --conditions=ctk-source "$here/08-ctkc-modules.ts" so "$HOME/ctk/vec-inputs/ctkc-wasm" "$B/ctkc-v2"
fi
base=()
if [ -n "${BASE:-}" ]; then
  rm -rf "$B/base" && mkdir -p "$B/base" && cp -r "$BASE/ours" "$BASE/ours-checked" "$B/base/"
  base=(--extra "base=$B/base/ours" --extra "base-checked=$B/base/ours-checked")
fi
for i in ${RUNS:-$(seq 1 "$n")}; do
  echo "== run $i of $n, $(date +%T)"
  bash ~/ctk/scripts/13-pve-bench-timed.sh "$HOME/ctk/results/$label-$i.json" --engines native,native-novec --simd \
    --extra "v1=$B/v1/ours" --extra "v1-checked=$B/v1/ours-checked" \
    --extra "v2=$B/v2/ours" --extra "v2-checked=$B/v2/ours-checked" \
    --extra "ctkc-v1=$B/ctkc-v1" --extra "ctkc-v2=$B/ctkc-v2" "${base[@]}"
done
echo "== done $(date +%T)"
