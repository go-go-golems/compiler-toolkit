#!/bin/bash
# v8c-08-count-instructions.sh OUT_DIR — instructions retired per unit of work (one scheduling step of sched, one loop
# iteration of props, one advance() of nbody), node 22.23.5 against ours-pgo, on this machine (a count under valgrind's
# callgrind, not a timing). Each kernel runs at two sizes; (Ir(N2) - Ir(N1)) / (N2 - N1) leaves out startup, compiles and
# tiering that happen once. node runs with --smc-check=all (its code is generated at run time) and --single-threaded: with
# V8's concurrent compiler thread, valgrind's serialized threads let the main thread run unoptimized code for a varying
# time (two runs at N 1000000 counted 395,006,628 and 2,624,917,086); single-threaded, two runs differ by 1.5%. Needs v8c-01-capture.sh OUT_DIR first (the profiles).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); root=$(git -C "$here" rev-parse --show-toplevel); js=$root/apps/js; bench=$js/bench
out=${1:?OUT_DIR}; out=$(cd "$out" && pwd); mkdir -p "$out/count"; cd "$out/count"
NODE=$HOME/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node
ir() { valgrind --tool=callgrind --callgrind-out-file=/dev/null "$@" 2>&1 >/dev/null | sed -n 's/.*Collected : //p'; }
for knn in sched:1000000:3000000 props:1000000:3000000 nbody:20000:60000; do
  IFS=: read -r k n1 n2 <<< "$knn"
  line="$k"
  for n in $n1 $n2; do
    [ -f "$k-$n.js" ] || (echo "const N = $n;"; cat "$bench/$k.js") > "$k-$n.js"
    [ -f "$k-$n.so" ] || (cd "$js" && node --conditions=ctk-source --stack-size=4000 "$here/v8c-07-build-native.ts" "$out/count" "$out/count/$k-$n.js" "$out/$k.prof.json" > /dev/null)
  done
  a1=$(ir --smc-check=all "$NODE" --single-threaded "$k-$n1.js"); a2=$(ir --smc-check=all "$NODE" --single-threaded "$k-$n2.js")
  b1=$(ir ./native/ctkc-wasi "./$k-$n1.so" program); b2=$(ir ./native/ctkc-wasi "./$k-$n2.so" program)
  node -e "const [n1,n2,a1,a2,b1,b2]=process.argv.slice(1).map(Number); const pn=(a2-a1)/(n2-n1), po=(b2-b1)/(n2-n1); console.log('$k: N '+n1+' / '+n2+'; node Ir '+a1+' / '+a2+' -> '+pn.toFixed(1)+' per unit; ours-pgo Ir '+b1+' / '+b2+' -> '+po.toFixed(1)+' per unit; ours / node '+(po/pn).toFixed(2))" $n1 $n2 $a1 $a2 $b1 $b2
done
