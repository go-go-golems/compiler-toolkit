#!/usr/bin/env bash
# 13-uu-vec-runs.sh — CTK-013's timing on uu (since 2026-12-06 every timed run goes there: the user, "move all tests
# from pve to uu which is beefy beefy"), the uu counterpart of 11-pve-vec-runs.sh, after CTK-011's 30-uu-simd-runs.sh.
# Inside uu, in this branch's tree synced as ~/ctk-uu/vec (17-uu.sh). Builds on the throughput CPUs, then N timed runs
# (default 3) through CTK-011's 19-uu-timed.sh (one lock, pinned to the reserved L3 group's CPU 15).
#
# What is built (into ~/ctk-uu/vec-build, outside the synced tree):
#   - bench/build.ts: native clang -O2 with and without its vectorizer, the wasm and -msimd128 modules (clang-18 here);
#   - base: the compiler at aa55305 (the tree ~/ctk-uu/vec-base, synced from `git archive aa55305`), on the same
#     modules; V1: this branch with --no-vectorize (every .s equal to V1's, diary Step 8); V2: this branch;
#   - ctk-c's modules (~/ctk-uu/vec-inputs/ctkc-wasm, from 08-ctkc-modules.ts wasm) through the three compilers.
# Engines: native, native-novec, and each build as an --extra; the SIMD modules as extras of their own (NAME-simd: a
# directory of links <bench>.so -> <bench>.simd.so), not with run.ts --simd, which would also time wazero (the user
# ended that comparison on 2026-12-06; run.ts adds wazero-compiler+simd to every --simd run). 10-compare.ts reads
# NAME-simd as NAME+simd.
#   17-uu.sh WORKTREE vec bash ~/ctk-uu/vec-scripts/13-uu-vec-runs.sh LABEL [N]
#   NOBUILD=1: reuse ~/ctk-uu/vec-build; RUNS="2 3": only those runs
set -euo pipefail
label=${1:?usage: $0 LABEL [N]}; n=${2:-3}
here=$(cd "$(dirname "$0")" && pwd)
B=$HOME/ctk-uu/vec-build
base_tree=$HOME/ctk-uu/vec-base
ctkc=$HOME/ctk-uu/vec-inputs/ctkc-wasm
bench() { (cd "$1/apps/wasm" && node --conditions=ctk-source --stack-size=4000 src/native/bench.ts "${@:2}"); }
if [ -z "${NOBUILD:-}" ]; then
  npm ci --no-audit --no-fund --loglevel=error
  # bench/build.ts always builds the wazero harness, offline: fill the module cache first (as 30-uu-simd-runs.sh)
  (cd apps/wasm/bench/wazero && GOFLAGS=-mod=mod GOPROXY=https://proxy.golang.org go mod download)
  node apps/wasm/bench/build.ts
  rm -rf "$B" && mkdir -p "$B/base" "$B/v1" "$B/v2"
  # the base compiler on the same modules
  (cd "$base_tree" && npm ci --no-audit --no-fund --loglevel=error)
  rm -rf "$base_tree/apps/wasm/bench/out" && mkdir -p "$base_tree/apps/wasm/bench/out"
  cp apps/wasm/bench/out/*.wasm "$base_tree/apps/wasm/bench/out/"
  bench "$base_tree"
  cp -r "$base_tree/apps/wasm/bench/out/ours" "$base_tree/apps/wasm/bench/out/ours-checked" "$B/base/"
  bench "$PWD" --no-vectorize
  cp -r apps/wasm/bench/out/ours apps/wasm/bench/out/ours-checked "$B/v1/"
  bench "$PWD"
  cp -r apps/wasm/bench/out/ours apps/wasm/bench/out/ours-checked "$B/v2/"
  CTK_REPO=$base_tree node --conditions=ctk-source "$here/08-ctkc-modules.ts" so "$ctkc" "$B/ctkc-base"
  CTK_REPO=$PWD node --conditions=ctk-source "$here/08-ctkc-modules.ts" so "$ctkc" "$B/ctkc-v1" --no-vectorize
  CTK_REPO=$PWD node --conditions=ctk-source "$here/08-ctkc-modules.ts" so "$ctkc" "$B/ctkc-v2"
  # the SIMD modules' objects under the scalar name, for --extra
  for v in base v1 v2; do
    for k in ours ours-checked; do
      mkdir -p "$B/$v/$k-simd"
      for f in "$B/$v/$k"/*.simd.so; do ln -sf "$f" "$B/$v/$k-simd/$(basename "$f" .simd.so).so"; done
    done
  done
  echo "built: $(ls "$B"/*/ours/*.so "$B"/ctkc-*/*.so | wc -l) objects"
fi
extras=()
for v in base v1 v2; do
  extras+=(--extra "$v=$B/$v/ours" --extra "$v-simd=$B/$v/ours-simd")
  extras+=(--extra "$v-checked=$B/$v/ours-checked" --extra "$v-checked-simd=$B/$v/ours-checked-simd")
done
for v in base v1 v2; do extras+=(--extra "ctkc-$v=$B/ctkc-$v"); done
cd apps/wasm
for i in ${RUNS:-$(seq 1 "$n")}; do
  echo "== run $i of $n, $(date +%T)"
  out=$HOME/ctk-uu/results/$label-$i
  bash ~/ctk-uu/scripts/19-uu-timed.sh "$out" node bench/run.ts --no-build --out "$out.json" \
    --engines native,native-novec "${extras[@]}"
done
echo "== done $(date +%T)"
