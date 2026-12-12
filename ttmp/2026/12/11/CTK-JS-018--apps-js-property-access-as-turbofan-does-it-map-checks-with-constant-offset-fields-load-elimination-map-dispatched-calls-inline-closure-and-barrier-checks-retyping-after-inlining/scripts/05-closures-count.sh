#!/bin/bash
# 05-closures-count.sh OUT_DIR — the closures kernel (R4's other beneficiary, not in CTK-JS-017's analysis/01) counted as
# analysis/01 counted sched, props and nbody: node 22.23.5 against ours-pgo, instructions retired per unit under
# callgrind at N = 200000 and 600000 (the difference over the difference of sizes), then ours split by function with
# the calls into each (IsClosureOf, WriteBarrier). Builds with CTK-JS-017's scripts/v8c-07-build-native.ts; the training
# profile is the kernel at N = 20000 on the ign interpreter. A count on this machine, not a timing.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); root=$(git -C "$here" rev-parse --show-toplevel); js=$root/apps/js
v8c=$(cd "$root"/ttmp/2026/12/10/CTK-JS-017--*/scripts && pwd)
out=${1:?OUT_DIR}; mkdir -p "$out"; out=$(cd "$out" && pwd); cd "$out"
NODE=$HOME/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node
k=closures
(echo "const N = 20000;"; cat "$js/bench/$k.js") > "$k-train.js"
[ -f "$k.prof.json" ] || (cd "$js" && node --conditions=ctk-source --stack-size=4000 src/cli.ts profile "$out/$k-train.js" -o "$out/$k.prof.json" > /dev/null)
ir() { valgrind --tool=callgrind --callgrind-out-file=/dev/null "$@" 2>&1 >/dev/null | sed -n 's/.*Collected : //p'; }
for n in 200000 600000; do
  (echo "const N = $n;"; cat "$js/bench/$k.js") > "$k-$n.js"
  [ -f "$k-$n.so" ] || (cd "$js" && node --conditions=ctk-source --stack-size=4000 "$v8c/v8c-07-build-native.ts" "$out" "$out/$k-$n.js" "$out/$k.prof.json" > /dev/null)
done
a1=$(ir --smc-check=all "$NODE" --single-threaded "$k-200000.js"); a2=$(ir --smc-check=all "$NODE" --single-threaded "$k-600000.js")
b1=$(ir ./native/ctkc-wasi "./$k-200000.so" program); b2=$(ir ./native/ctkc-wasi "./$k-600000.so" program)
node -e "const [a1,a2,b1,b2]=process.argv.slice(1).map(Number); const pn=(a2-a1)/400000, po=(b2-b1)/400000; console.log('closures: N 200000 / 600000; node Ir '+a1+' / '+a2+' -> '+pn.toFixed(1)+' per unit; ours-pgo Ir '+b1+' / '+b2+' -> '+po.toFixed(1)+' per unit; ours / node '+(po/pn).toFixed(2))" $a1 $a2 $b1 $b2
valgrind --tool=callgrind --callgrind-out-file="$k.callgrind" ./native/ctkc-wasi "./$k-200000.so" program > /dev/null 2>&1
callgrind_annotate --threshold=99.9 "$k.callgrind" > "$k.annotate.txt"
callgrind_annotate --tree=caller --threshold=99.9 "$k.callgrind" > "$k.callers.txt"
node -e '
  const fs = require("fs");
  const names = JSON.parse(fs.readFileSync("closures-200000.so.names.json", "utf8"));
  const nm = s => s.replace(/__ctkw_f(\d+)/g, (_, i) => names[+i] ?? `f${i}`);
  const rows = fs.readFileSync("closures.annotate.txt", "utf8").split("\n").filter(l => /^\s*[\d,]+ \(/.test(l) && !/PROGRAM TOTALS/.test(l)).slice(0, 10);
  console.log("by function at N = 200000 (instructions, self):");
  for (const l of rows) console.log("  " + nm(l.trim().replace(/\s+/g, " ")));
  const calls = new Map(); let pending = 0;
  for (const l of fs.readFileSync("closures.callers.txt", "utf8").split("\n")) {
    const m = l.match(/<\s+\S*:\S+ \(([\d,]+)x\)/); if (m) { pending += +m[1].replace(/,/g, ""); continue; }
    const c = l.match(/\*\s+\S*:(\S+)/); if (c) { calls.set(nm(c[1]), pending); pending = 0; continue; }
    if (!l.trim()) pending = 0;
  }
  console.log("calls per unit: " + [...calls].filter(([f]) => /IsClosureOf|WriteBarrier|CallFunction|CreateClosure|AllocateRaw/.test(f)).map(([f, c]) => `${f} ${(c / 200000).toFixed(2)}`).join(", "));
'
