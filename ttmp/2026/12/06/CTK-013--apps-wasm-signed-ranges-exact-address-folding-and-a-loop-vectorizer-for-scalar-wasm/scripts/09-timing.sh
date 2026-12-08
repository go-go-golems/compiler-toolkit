#!/usr/bin/env bash
# 09-timing.sh — CTK-013: three timed runs of the 13 benchmarks, base (the branch point aa55305), V1 and V2, plain and
# checked, scalar and SIMD modules, and ctk-c's modules through the three compilers; native clang -O2 with and without
# its vectorizer as the reference. Follows apps/wasm/bench/README.md and the brief: waits for no other timing
# (~/.cache/ctk-timing.active) and a load below 2 — after an hour it runs at whatever load there is (never while the
# flag exists), and records the load before each run; holds the flag while it runs.
#   ttmp/.../scripts/09-timing.sh SO_DIR      (from the repository root)
# SO_DIR holds so-{base,v1,v2}/{ours,ours-checked}/<bench>{,.simd}.so and so-ctkc-{base,v1,v2}/<bench>.so.
# Writes apps/wasm/bench/results/<date>-ctk013.json/.md, -2, -3; combine with CTK-009's scripts/51-combine-simd.ts.
# Not used for the ticket's numbers: stopped while it waited for a quiet laptop when timing moved to the bench VM and
# then to uu (diary Steps 8 and 10); 13-uu-vec-runs.sh made them.
set -euo pipefail
D=${1:?usage: 09-timing.sh SO_DIR}
FLAG=~/.cache/ctk-timing.active
t0=$SECONDS
until [ ! -e "$FLAG" ] && [ "$(cut -d' ' -f1 /proc/loadavg | cut -d. -f1)" -lt 2 ]; do
  if [ ! -e "$FLAG" ] && [ $((SECONDS - t0)) -ge 3600 ]; then
    echo "== waited $(((SECONDS - t0) / 60)) min; running at load $(cut -d' ' -f1-3 /proc/loadavg)"
    break
  fi
  sleep 60
done
mkdir -p ~/.cache && touch "$FLAG"
trap 'rm -f "$FLAG"' EXIT
extra=()
for v in base v1 v2; do
  extra+=(--extra "$v=$D/so-$v/ours" --extra "$v-checked=$D/so-$v/ours-checked")
done
for v in base v1 v2; do extra+=(--extra "ctkc-$v=$D/so-ctkc-$v"); done
for i in 1 2 3; do
  echo "== run $i, $(date +%T), load $(cut -d' ' -f1-3 /proc/loadavg)"
  node apps/wasm/bench/run.ts --simd --no-build --engines native,native-novec "${extra[@]}" \
    --out "apps/wasm/bench/results/$(date +%F)-ctk013.json"
done
echo "== done $(date +%T), load $(cut -d' ' -f1-3 /proc/loadavg)"
