#!/usr/bin/env bash
# 10-callgrind.sh OUT SIDE=TREE… — diary step 3: navier-stokes' profiled native build with function names
# (02-native-named.ts) in each tree, then callgrind over the whole run and the top functions by name (03-cg-names.py).
#   10-callgrind.sh $S before=../js-018i-base fix=.
# (the .ts script is copied into the tree's apps/js for the run: it imports the compiler from where it lies)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
out=$1; shift
ns=$out/after/js/navier-stokes-N30-SEED49734321 nsp=$out/after/js/navier-stokes-N2-SEED49734321.profile.json
for pair in "$@"; do
  side=${pair%%=*} tree=${pair#*=}
  mkdir -p "$out/n-$side"
  cp "$here/02-native-named.ts" "$tree/apps/js/native-named.tmp.ts"
  (cd "$tree/apps/js" && node --conditions=ctk-source --stack-size=4000 --max-old-space-size=8000 native-named.tmp.ts "$ns.listing" "$ns.js" "$nsp" "$out/n-$side/ns.so")
  rm "$tree/apps/js/native-named.tmp.ts"
  (cd "$out/n-$side" && valgrind --tool=callgrind --callgrind-out-file=cg.out ./native/ctkc-wasi ./ns.so program > cg.stdout 2> cg.stderr) &
done
wait
for pair in "$@"; do side=${pair%%=*}; grep Collected "$out/n-$side/cg.stderr"; python3 -I "$here/03-cg-names.py" "$out/n-$side/cg.out" "$out/n-$side/ns.so.names.json" 12; done
