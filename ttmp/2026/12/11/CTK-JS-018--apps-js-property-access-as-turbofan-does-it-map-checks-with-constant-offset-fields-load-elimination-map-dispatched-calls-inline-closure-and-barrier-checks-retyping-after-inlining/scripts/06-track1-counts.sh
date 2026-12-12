#!/bin/bash
# 06-track1-counts.sh OUT_DIR — Track 1's progress measure: ours-pgo's instructions retired per unit of work (sched:
# one step, props: one iteration, nbody: one advance) on this machine under callgrind, as CTK-JS-017's
# v8c-08-count-instructions.sh counts them, without node (its numbers are analysis/01's: 150.3, 84.1, 1063.5).
# Profiles at the training sizes of tools/bench-js's ours-pgo (sched, props 20000; nbody 2000), made once per OUT_DIR.
# A count, not a timing.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); root=$(git -C "$here" rev-parse --show-toplevel); js=$root/apps/js; bench=$js/bench
v8c=$(ls -d "$root"/ttmp/2026/12/10/CTK-JS-017--*/scripts)
out=${1:?OUT_DIR}; mkdir -p "$out/count"; out=$(cd "$out" && pwd); cd "$out"
for kt in sched:20000 props:20000 nbody:2000; do
  k=${kt%%:*}; t=${kt#*:}
  (echo "const N = $t;"; cat "$bench/$k.js") > "$k-train-$t.js"
  [ -f "$k.prof.json" ] || (cd "$js" && node --conditions=ctk-source --stack-size=4000 src/cli.ts profile "$out/$k-train-$t.js" -o "$out/$k.prof.json" > /dev/null 2>&1)
done
cd "$out/count"
ir() { valgrind --tool=callgrind --callgrind-out-file=/dev/null "$@" 2>&1 >/dev/null | sed -n 's/.*Collected : //p'; }
for knn in sched:1000000:3000000 props:1000000:3000000 nbody:20000:60000; do
  IFS=: read -r k n1 n2 <<< "$knn"
  for n in $n1 $n2; do
    (echo "const N = $n;"; cat "$bench/$k.js") > "$k-$n.js"
    rm -f "$k-$n.so"
    (cd "$js" && node --conditions=ctk-source --stack-size=4000 "$v8c/v8c-07-build-native.ts" "$out/count" "$out/count/$k-$n.js" "$out/$k.prof.json" > /dev/null)
  done
  b1=$(ir ./native/ctkc-wasi "./$k-$n1.so" program); b2=$(ir ./native/ctkc-wasi "./$k-$n2.so" program)
  node -e "const [n1,n2,b1,b2]=process.argv.slice(1).map(Number); console.log('$k: N '+n1+' / '+n2+'; ours-pgo Ir '+b1+' / '+b2+' -> '+((b2-b1)/(n2-n1)).toFixed(1)+' per unit')" $n1 $n2 $b1 $b2
done
