#!/bin/bash
# 02-adversarial-ours.sh OUT_DIR — the programs of sources/adversarial/ on apps/js as it is (the baseline the build must
# keep): each trained on the ign interpreter at N = 2000 (the training run sees every change the program makes), then
# compiled whole with that profile and run natively at N = 20000, its output checked against node 22.23.5's.
# Writes sources/adversarial/ours-baseline.txt.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); src=$(cd "$here/../sources/adversarial" && pwd); root=$(git -C "$here" rev-parse --show-toplevel)
out=${1:?OUT_DIR}; mkdir -p "$out"; out=$(cd "$out" && pwd)
cd "$root/apps/js"
{
  echo "# the adversarial programs on apps/js at $(git -C "$root" rev-parse --short HEAD): trained at N = 2000, run at N = 20000 (native, --check)"
  for js in "$src"/*.js; do
    k=$(basename "$js" .js)
    (echo "const N = 2000;"; cat "$js") > "$out/$k-train.js"
    (echo "const N = 20000;"; cat "$js") > "$out/$k-run.js"
    node --conditions=ctk-source --stack-size=4000 src/cli.ts profile "$out/$k-train.js" -o "$out/$k.prof.json" > /dev/null 2>&1 || { echo "$k: profile failed"; continue; }
    r=$(node --conditions=ctk-source --stack-size=4000 src/cli.ts run "$out/$k-run.js" --whole --engine native --profile "$out/$k.prof.json" --check 2>&1 | tail -3 | tr '\n' ' ')
    echo "$k: $r"
  done
} | tee "$src/ours-baseline.txt"
