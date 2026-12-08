#!/usr/bin/env bash
# 02-quiet-calibration.sh — CTK-029 phase 5: the calibration of quietCores (design §6.4, §10 question 3). Runs on uu,
# in a tree of this repository with node_modules (gated's copy of the branch's tree, ~/ctk-uu/gated/trees/<tree>), and
# times one small workload under tools/uu/timed.sh four times:
#   alone    nothing of ours beside it;
#   cap      beside 4 cores of gate work (quietCores 4): spec/native's runner with 4 jobs on CPUs 0-3,16-19;
#   full     beside 12 cores of gate work with a memory-heavy suite, as without the cap: spec/native with 8 jobs on
#            CPUs 4-11,20-27 and gcc-torture natively with 4 jobs on CPUs 0-3,16-19;
#   alone2   nothing again: the drift of the machine over the calibration.
# The workload: four clang -O2 kernels of tools/bench (matmul, jacobi2d, sieve, fib), 5 rounds. The load runs in loops,
# each in a process group of its own (job control), killed at the end however the script ends. Results:
# ~/ctk-uu/results/ctk029-calib/{alone,cap,full,alone2}.{json,md,state.txt}, and a table on stdout.
#   ssh manuel@uu.local 'bash -s' -- TREE_DIR < 02-quiet-calibration.sh
set -euo pipefail
set -m # each background job in a process group of its own
tree=${1:?usage: bash -s -- TREE_DIR}
. ~/ctk-uu/env
cd "$tree"
n=(node --conditions=ctk-source --stack-size=4000)
K=matmul,jacobi2d,sieve,fib
out=$HOME/ctk-uu/results/ctk029-calib
rm -rf "$out"; mkdir -p "$out"
"${n[@]}" tools/bench/bench.ts build --workloads $K --builds clang > "$out/build.log" 2>&1
groups=()
stop() {
  for g in "${groups[@]}"; do kill -TERM -- "-$g" 2> /dev/null || true; done
  sleep 2
  for g in "${groups[@]}"; do kill -KILL -- "-$g" 2> /dev/null || true; done
  groups=()
}
trap stop EXIT
# load CPUS DIR CMD…: CMD again and again in DIR, pinned to CPUS
load() {
  local cpus=$1 dir=$2; shift 2
  taskset -c "$cpus" bash -c 'cd "$1"; shift; while :; do "$@" > /dev/null 2>&1; done' loop "$dir" "$@" &
  groups+=($!)
}
timed() {
  local t=$(date +%s)
  bash tools/uu/timed.sh "$out/$1" "${n[@]}" tools/bench/bench.ts run --no-build --workloads $K --builds clang --rounds 5 --label "$1" --out "$out/$1.json" > "$out/$1.log" 2>&1
  echo "$1: $(( $(date +%s) - t )) s; $(head -1 "$out/$1.state.txt")"
}
spec() { echo apps/wasm "${n[@]}" src/spec/main.ts --native --jobs "$1" --work "$out/w-spec-$1"; }
torture=(apps/c "${n[@]}" corpus/gcc-torture.ts --engines native --jobs 4 --dir "$CTK_THIRD_PARTY/gcc-torture/gcc/testsuite/gcc.c-torture/execute" --work "$out/w-torture" --out "$out/w-torture/details.json")
timed alone
load 0-3,16-19 $(spec 4)
sleep 20
timed cap
stop
load 4-11,20-27 $(spec 8)
load 0-3,16-19 "${torture[@]}"
sleep 30
timed full
stop
timed alone2
rm -rf "$out"/w-*
# each cell's median per condition, and its ratio to alone's
node -e '
const fs = require("fs"), d = process.argv[1], runs = ["alone", "cap", "full", "alone2"];
const cells = Object.fromEntries(runs.map(r => [r, JSON.parse(fs.readFileSync(`${d}/${r}.json`, "utf8")).cells]));
const key = c => `${c.workload}/${c.build}`;
console.log(["cell", ...runs.map(r => `${r} median (spread)`), "cap/alone", "full/alone", "alone2/alone"].join(" | "));
for (const c of cells.alone) {
  const m = r => cells[r].find(x => key(x) === key(c));
  const row = runs.map(r => `${(m(r).median / 1e6).toFixed(2)} ms (${(m(r).spread * 100).toFixed(1)}%)`);
  const ratio = r => (m(r).median / c.median).toFixed(3);
  console.log([key(c), ...row, ratio("cap"), ratio("full"), ratio("alone2")].join(" | "));
}' "$out"
