#!/bin/bash
# v8c-10-callgrind-profile.sh OUT_DIR — where ours-pgo's instructions go, per function, for sched (N 1000000), props
# (N 1000000) and nbody (N 20000), from the builds v8c-08-count-instructions.sh made: callgrind's instructions per
# function (self, and calls into it), the native symbols __ctkw_f<i> named by <program>.so.names.json. A count on this
# machine, not a timing.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); root=$(git -C "$here" rev-parse --show-toplevel); js=$root/apps/js
out=${1:?OUT_DIR}; out=$(cd "$out" && pwd); cd "$out/count"
for kn in sched:1000000 props:1000000 nbody:20000; do
  k=${kn%%:*}; n=${kn#*:}
  [ -f "$k-$n.so.names.json" ] || (rm -f "$k-$n.so"; cd "$js" && node --conditions=ctk-source --stack-size=4000 "$here/v8c-07-build-native.ts" "$out/count" "$out/count/$k-$n.js" "$out/$k.prof.json" > /dev/null)
  valgrind --tool=callgrind --callgrind-out-file="$k-$n.callgrind" ./native/ctkc-wasi "./$k-$n.so" program > /dev/null 2>&1
  callgrind_annotate --threshold=99.9 "$k-$n.callgrind" > "$k-$n.annotate.txt"
  # calls into each function: callgrind_annotate --tree=caller lists "N x caller" for each callee
  callgrind_annotate --tree=caller --threshold=99.9 "$k-$n.callgrind" > "$k-$n.callers.txt"
  node -e '
    const fs = require("fs"); const [k, n] = process.argv.slice(1);
    const names = JSON.parse(fs.readFileSync(`${k}-${n}.so.names.json`, "utf8"));
    const nm = s => s.replace(/__ctkw_f(\d+)/g, (_, i) => names[+i] ?? `f${i}`);
    const total = +fs.readFileSync(`${k}-${n}.annotate.txt`, "utf8").match(/([\d,]+) \([^)]*\)\s+PROGRAM TOTALS/)[1].replace(/,/g, "");
    console.log(`== ${k} N ${n}: ${total} instructions`);
    const rows = fs.readFileSync(`${k}-${n}.annotate.txt`, "utf8").split("\n").filter(l => /^\s*[\d,]+ \(/.test(l) && !/PROGRAM TOTALS/.test(l)).slice(0, 14);
    for (const l of rows) console.log("  " + nm(l.trim().replace(/\s+/g, " ")));
    // the callers file: the callers of a function ("Ir (pct) < file:caller (Nx)") come just before the line of the function ("Ir (pct) * file:fn")
    const calls = new Map(); let pending = 0;
    for (const l of fs.readFileSync(`${k}-${n}.callers.txt`, "utf8").split("\n")) {
      const m = l.match(/<\s+\S*:\S+ \(([\d,]+)x\)/); if (m) { pending += +m[1].replace(/,/g, ""); continue; }
      const c = l.match(/\*\s+\S*:(\S+)/); if (c) { calls.set(nm(c[1]), pending); pending = 0; continue; }
      if (!l.trim()) pending = 0;
    }
    console.log("  calls into: " + [...calls].filter(([f, c]) => c >= +n).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([f, c]) => `${f} ${c} (${(c / n).toFixed(2)} per unit)`).join("; "));
  ' "$k" "$n"
done
