#!/bin/bash
# t2-01-counts.sh OUT_DIR [kernel…] — Track 2's progress measure: ours-pgo's instructions retired per unit of work on the
# laptop under callgrind (sched and props: one step / iteration, N 1000000 and 3000000; closures: N 200000 and 600000;
# nbody: one advance, N 20000 and 60000),
# the difference over the difference of sizes, as CTK-JS-017's v8c-08 counts them, and the calls per unit into
# IsClosureOf and WriteBarrier at the first size. node is not run (its counts are analysis/01's). Training profile:
# the kernel at N = 20000 on the ign interpreter. Builds with t2-02-build-native.ts (CTK-JS-017's v8c-07). A count, not a timing.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); root=$(git -C "$here" rev-parse --show-toplevel); js=$root/apps/js

out=${1:?OUT_DIR}; shift; mkdir -p "$out"; out=$(cd "$out" && pwd); cd "$out"
kernels=${*:-sched props closures}
ir() { valgrind --tool=callgrind --callgrind-out-file=/dev/null "$@" 2>&1 >/dev/null | sed -n 's/.*Collected : //p'; }
for k in $kernels; do
  case $k in closures) n1=200000; n2=600000;; nbody) n1=20000; n2=60000;; *) n1=1000000; n2=3000000;; esac
  (echo "const N = 20000;"; cat "$js/bench/$k.js") > "$k-train.js"
  [ -f "$k.prof.json" ] || (cd "$js" && node --conditions=ctk-source --stack-size=4000 src/cli.ts profile "$out/$k-train.js" -o "$out/$k.prof.json" > /dev/null 2>&1)
  for n in $n1 $n2; do
    (echo "const N = $n;"; cat "$js/bench/$k.js") > "$k-$n.js"
    [ -f "$k-$n.so" ] || (cd "$js" && node --conditions=ctk-source --stack-size=4000 "$here/t2-02-build-native.ts" "$out" "$out/$k-$n.js" "$out/$k.prof.json" > /dev/null 2>&1)
  done
  b1=$(ir ./native/ctkc-wasi "./$k-$n1.so" program); b2=$(ir ./native/ctkc-wasi "./$k-$n2.so" program)
  valgrind --tool=callgrind --callgrind-out-file="$k-$n1.callgrind" ./native/ctkc-wasi "./$k-$n1.so" program > /dev/null 2>&1
  callgrind_annotate --tree=caller --threshold=99.9 "$k-$n1.callgrind" > "$k-$n1.callers.txt"
  node -e '
    const fs = require("fs"); const [k, n1, n2, b1, b2] = process.argv.slice(1);
    const names = JSON.parse(fs.readFileSync(`${k}-${n1}.so.names.json`, "utf8"));
    const nm = s => s.replace(/__ctkw_f(\d+)/g, (_, i) => names[+i] ?? `f${i}`);
    const calls = new Map(); let pending = 0;
    for (const l of fs.readFileSync(`${k}-${n1}.callers.txt`, "utf8").split("\n")) {
      const m = l.match(/<\s+\S*:\S+ \(([\d,]+)x\)/); if (m) { pending += +m[1].replace(/,/g, ""); continue; }
      const c = l.match(/\*\s+\S*:(\S+)/); if (c) { calls.set(nm(c[1]), pending); pending = 0; continue; }
      if (!l.trim()) pending = 0;
    }
    const per = (+b2 - +b1) / (+n2 - +n1);
    const of = f => ((calls.get(f) ?? 0) / +n1).toFixed(2);
    console.log(`${k}: N ${n1} / ${n2}; ours-pgo Ir ${b1} / ${b2} -> ${per.toFixed(1)} per unit; calls per unit: IsClosureOf ${of("IsClosureOf")}, WriteBarrier ${of("WriteBarrier")}`);
  ' "$k" "$n1" "$n2" "$b1" "$b2"
done
