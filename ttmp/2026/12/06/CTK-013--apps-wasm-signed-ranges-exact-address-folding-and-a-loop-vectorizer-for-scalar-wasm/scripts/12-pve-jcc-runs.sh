#!/usr/bin/env bash
# 12-pve-jcc-runs.sh — CTK-013, inside the ctk-bench VM after 11-pve-vec-runs.sh (whose builds in ~/ctk/vec-build it
# reuses): how much the JCC erratum costs our code. On Skylake-derived cores (the VM's Xeon E-2224 is Coffee Lake) the
# microcode fix for the erratum keeps a jump that crosses or ends on a 32-byte boundary (a macro-fused cmp/jcc counts as
# one) out of the decoded-uop cache, so a hot loop whose back branch sits there runs from the legacy decoders. Our
# backend does not place branches; V2's jacobi2d has its second sweep's vector loop branch ending at 0x167f (diary
# Step 9). This relinks the base's (11's BASE), V1's and V2's .s files with GNU as's -mbranches-within-32B-boundaries (padding before such
# jumps; no other change) and times them against the plain links, N runs (default 3) with CTK-011's
# 13-pve-bench-timed.sh. Engines: native and the six extras; scalar modules only (no --simd, which would also make
# run.ts time wazero-compiler+simd).
#   CTK-011/scripts/12-pve-bench.sh WORKTREE vec bash ~/ctk/vec-scripts/12-pve-jcc-runs.sh LABEL [N]
# Never ran: timing left pve before its turn (diary Step 10), and uu's Zen 2 has no JCC erratum.
set -euo pipefail
label=${1:?usage: $0 LABEL [N]}; n=${2:-3}
B=$HOME/ctk/vec-build
for v in base v1 v2; do
  src=$B/$v/ours; dst=$B/$v-jcc/ours
  rm -rf "$dst" && mkdir -p "$dst" && cp "$src"/libctkwasm.so "$dst/"
  for s in "$src"/*.s; do
    b=$(basename "$s" .s)
    cp "$s" "$dst/"
    cc -shared -o "$dst/$b.so" "$dst/$b.s" "-L$dst" -lctkwasm "-Wl,-rpath,$dst" -Wl,-z,noexecstack \
      -Wa,-mbranches-within-32B-boundaries
  done
  echo "relinked $(ls "$dst"/*.so | wc -l) objects into $dst"
done
for i in $(seq 1 "$n"); do
  echo "== run $i of $n, $(date +%T)"
  bash ~/ctk/scripts/13-pve-bench-timed.sh "$HOME/ctk/results/$label-$i.json" --engines native \
    --extra "base=$B/base/ours" --extra "base-jcc=$B/base-jcc/ours" --extra "v1=$B/v1/ours" --extra "v1-jcc=$B/v1-jcc/ours" --extra "v2=$B/v2/ours" --extra "v2-jcc=$B/v2-jcc/ours"
done
echo "== done $(date +%T)"
