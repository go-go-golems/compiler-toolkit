#!/usr/bin/env bash
# 01-calib-in-group.sh — CTK-043 calibration C1: may several timed processes share one L3 group (option 2)?
#
# Runs on uu as the command of a gated `timing` request (the ticket's gate/55-calib-in-group.ts replaces the timing
# family's argv with this script; `npm run gate -- timing --label L`). gated gives the request one timing CPU, and
# tools/uu/timed.sh keeps that CPU's L3 group idle while this script runs under it: the group is ours.
#
#   bash 01-calib-in-group.sh LABEL COMMIT WORK
#
# Inside the group: a fixed set of workloads timed on the timing CPU C (the probe), four times:
#   alone    nothing else in the group;
#   pair     the probe, and the same workloads in a loop on one other core of the group (one hardware thread of it);
#   quad     the probe, and the loop on each of the group's three other cores;
#   alone2   nothing again: the drift of the machine over the calibration.
# Every SMT sibling stays idle: a slot is a core. The loops keep CTK_UU_TIMING in their environment, so timed.sh's
# re-pin leaves them on their cores. The probe's workloads: 8 C kernels of tools/bench (clang -O2; matmul, jacobi2d,
# binary_trees and quicksort touch the most memory) and 6 JS workloads of tools/bench-js on node and ours (splay and
# richards are programs; arrays and strbuild allocate). The results: ~/ctk-uu/results/LABEL/{c,js}-{alone,pair,quad,
# alone2}.json, a table per cell of each condition's median against alone's, written to ~/ctk-uu/results/LABEL.md.
set -euo pipefail
label=$1 commit=$2 work=$3/calib
[ "${CTK_UU_TIMING:-}" = 1 ] || exec env CTK_COMMIT="$commit" CTK_GATED_TIMING=1 bash tools/uu/timed.sh "$HOME/ctk-uu/results/$label" bash "$0" "$@"
# from here on: under timed.sh, on CPU $CTK_UU_CPU, its group idle
cpu=$CTK_UU_CPU
n=(node --conditions=ctk-source --stack-size=4000 --max-old-space-size=12288)
out=$HOME/ctk-uu/results/$label
mkdir -p "$out" "$work"
K=fib,sieve,matmul,nbody,sha256,quicksort,jacobi2d,binary_trees
J=fib,strbuild,arrays,closures,splay,richards
# the build runs on the probe's CPU (the group is idle and ours); it is not timed
taskset -c "$cpu" "${n[@]}" tools/bench/bench.ts build --workloads $K --builds clang --work "$work/c" > "$out/build.log" 2>&1
taskset -c "$cpu" "${n[@]}" tools/bench-js/bench.ts build --workloads $J --builds node,ours --work "$work/js" >> "$out/build.log" 2>&1
# the other cores of the group: one hardware thread of each, the probe's core left out
sib() { cat "/sys/devices/system/cpu/cpu$1/topology/thread_siblings_list"; }
others=()
group=$(awk -F, '{ for (i = 1; i <= NF; i++) { n = split($i, r, "-"); for (c = r[1]; c <= (n > 1 ? r[2] : r[1]); c++) printf "%d ", c } }' "/sys/devices/system/cpu/cpu$cpu/cache/index3/shared_cpu_list")
mine=" $(tr ',-' '  ' <<< "$(sib "$cpu")") "
for c in $group; do
  case "$mine" in *" $c "*) continue ;; esac
  first=$(sib "$c" | cut -d, -f1 | cut -d- -f1)
  [ "$first" = "$c" ] && others+=("$c")
done
echo "probe on CPU $cpu; the group's other cores: ${others[*]}" | tee "$out/cores.txt"
set -m # each loop in a process group of its own
loops=()
stop() {
  for g in "${loops[@]}"; do kill -TERM -- "-$g" 2> /dev/null || true; done
  sleep 1
  for g in "${loops[@]}"; do kill -KILL -- "-$g" 2> /dev/null || true; done
  loops=()
}
trap stop EXIT
# load CPU: the probe's workloads again and again on CPU, C and JS by turns
load() {
  taskset -c "$1" bash -c 'while :; do "$@" tools/bench/bench.ts run --no-build --workloads '"$K"' --builds clang --rounds 1 --calls 5 --warmup 1 --work "'"$work"'/c" --out /dev/null > /dev/null 2>&1; "$@" tools/bench-js/bench.ts run --no-build --workloads '"$J"' --builds node,ours --rounds 1 --work "'"$work"'/js" --out /dev/null > /dev/null 2>&1; done' loop "${n[@]}" &
  loops+=($!)
}
probe() {
  local t=$(date +%s)
  taskset -c "$cpu" "${n[@]}" tools/bench/bench.ts run --no-build --workloads $K --builds clang --rounds 5 --calls 5 --warmup 1 --work "$work/c" --label "c-$1" --out "$out/c-$1.json" > "$out/c-$1.log" 2>&1
  taskset -c "$cpu" "${n[@]}" tools/bench-js/bench.ts run --no-build --workloads $J --builds node,ours --rounds 5 --work "$work/js" --label "js-$1" --out "$out/js-$1.json" > "$out/js-$1.log" 2>&1
  echo "$1: $(($(date +%s) - t)) s, loops on CPUs ${2:-none}"
}
probe alone
load "${others[0]}"
sleep 15
probe pair "${others[0]}"
load "${others[1]}"
load "${others[2]}"
sleep 15
probe quad "${others[*]}"
stop
sleep 15
probe alone2
# each cell: its median per condition, and the ratio to alone's; the clock of each condition's rounds
node -e '
const fs = require("fs"), d = process.argv[1], runs = ["alone", "pair", "quad", "alone2"];
const L = ["# CTK-043 C1: timed processes sharing one L3 group", "", fs.readFileSync(`${d}/cores.txt`, "utf8").trim(), ""];
L.push("| cell | alone ms (spread) | pair/alone | quad/alone | alone2/alone |", "|---|---:|---:|---:|---:|");
const worst = { pair: 0, quad: 0, alone2: 0 };
for (const set of ["c", "js"]) {
  const res = Object.fromEntries(runs.map(r => [r, JSON.parse(fs.readFileSync(`${d}/${set}-${r}.json`, "utf8"))]));
  for (const c of res.alone.cells) {
    const m = r => res[r].cells.find(x => x.workload === c.workload && x.build === c.build).median / c.median;
    for (const r of ["pair", "quad", "alone2"]) worst[r] = Math.max(worst[r], Math.abs(m(r) - 1));
    L.push(`| ${c.workload} ${c.build} | ${(c.median / 1e6).toFixed(1)} (${(c.spread * 100).toFixed(1)} %) | ${m("pair").toFixed(3)} | ${m("quad").toFixed(3)} | ${m("alone2").toFixed(3)} |`);
  }
  for (const r of runs) L.push(`- ${set} ${r}: clock ${res[r].rounds.map(x => x.clock_mhz).join(", ")} MHz`);
}
L.push("", `largest |ratio - 1|: pair ${(worst.pair * 100).toFixed(1)} %, quad ${(worst.quad * 100).toFixed(1)} %, alone2 (drift) ${(worst.alone2 * 100).toFixed(1)} %`);
fs.writeFileSync(`${d}.md`, L.join("\n") + "\n");
console.log(L.join("\n"));
' "$out"
