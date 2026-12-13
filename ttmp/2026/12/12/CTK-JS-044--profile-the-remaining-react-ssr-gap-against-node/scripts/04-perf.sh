#!/usr/bin/env bash
# Local user-space counters and cycle samples. No local timings are used.
set -euo pipefail
s=$(realpath "$(dirname "$0")")
w=$s/work
export TMPDIR=$w
d=$(cat "$w/cost-dir")
ctk=("$d/ctkc-wasi" "$d/program.so" program)
node=(/home/manuel/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node tools/bench-js/js/node-run.cjs "$w/react-ssr200.js")
events=cycles:u,instructions:u,branches:u,branch-misses:u,cache-references:u,cache-misses:u
counters() {
  local tag=$1
  shift
  perf stat -x, -o "$w/$tag.stat" -e "$events" -- "$@" > "$w/$tag.out"
  awk -F, '$3 ~ /:u$/ {print $3 "\t" $1 "\t" $5}' "$w/$tag.stat" > "$s/../sources/$tag.counters.tsv"
}
counters node "${node[@]}"
counters ctk "${ctk[@]}"
diff -u "$w/node.out" "$w/ctk.out"
perf record -e cycles:u -F 997 --all-user -N -o "$w/perf.data" -- "${ctk[@]}" > "$w/sampled.out"
diff -u "$w/node.out" "$w/sampled.out"
perf script -i "$w/perf.data" -F period,ip,sym,dso > "$w/samples.txt"
cat "$w/ctk.out"
