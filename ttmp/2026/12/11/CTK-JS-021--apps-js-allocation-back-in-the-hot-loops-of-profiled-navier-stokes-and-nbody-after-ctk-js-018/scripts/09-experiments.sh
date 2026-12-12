#!/usr/bin/env bash
# 09-experiments.sh TREE OUT — diary steps 2–3: the pass toggle and the one-line experiments, each a profiled Wasm build
# (01-gcwasm.ts) and a run (06-wasm-gc.sh). TREE is a scratch worktree at 08bafb2 (the edits are applied there and
# reverted with git checkout). Experiments, in the order run:
#   noelim    compileWhole { eliminateLoads: false }                                   (ns 74, nbody 858: not R2)
#   stores    lowerKeyedStore's doubles argument `true` at every site                  (ns 13)
#   keyed     lowerKeyedLoad's too                                                     (ns 1; nbody 858)
#   fused     + storedAt with store_field and store_transition                         (nbody 0)
# (the .ts script is copied into the tree's apps/js for the run: it imports the compiler from where it lies)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
tree=$1 out=$2
ns=$out/after/js/navier-stokes-N30-SEED49734321 nsp=$out/after/js/navier-stokes-N2-SEED49734321.profile.json
nb=$out/after/js/nbody-3000000 nbp=$out/after/js/nbody-2000.profile.json
cp "$here/01-gcwasm.ts" "$tree/apps/js/gcwasm.tmp.ts"; trap 'rm -f "$tree/apps/js/gcwasm.tmp.ts"' EXIT
build() { (cd "$tree/apps/js" && node --conditions=ctk-source --stack-size=4000 --max-old-space-size=8000 gcwasm.tmp.ts "$@"); }
build "$ns.listing" "$ns.js" "$nsp" "$out/ns-noelim.wasm" '{"eliminateLoads":false}'
build "$nb.listing" "$nb.js" "$nbp" "$out/nb-noelim.wasm" '{"eliminateLoads":false}'
w=$tree/apps/js/src/whole.ts
sed -i 's/stored(v.args\[2\] as V), int32, !!v.attrs.doubles, value/stored(v.args[2] as V), int32, true, value/' "$w"
build "$ns.listing" "$ns.js" "$nsp" "$out/ns-stores.wasm"
sed -i 's/int32, !!v.attrs.doubles, loadMiss/int32, true, loadMiss/g' "$w"
build "$ns.listing" "$ns.js" "$nsp" "$out/ns-keyed.wasm"
build "$nb.listing" "$nb.js" "$nbp" "$out/nb-keyed.wasm"
sed -i "s/(x.kind === 'named_store' ? 1 : x.kind === 'keyed_store' ? 2 : -1)/(x.kind === 'named_store' || x.kind === 'store_field' || x.kind === 'store_transition' ? 1 : x.kind === 'keyed_store' ? 2 : -1)/" "$w"
build "$nb.listing" "$nb.js" "$nbp" "$out/nb-fused.wasm"
(cd "$tree" && git checkout apps/js/src/whole.ts)
"$here/06-wasm-gc.sh" "$out" "$out"/ns-noelim.wasm "$out"/nb-noelim.wasm "$out"/ns-stores.wasm "$out"/ns-keyed.wasm "$out"/nb-keyed.wasm "$out"/nb-fused.wasm
