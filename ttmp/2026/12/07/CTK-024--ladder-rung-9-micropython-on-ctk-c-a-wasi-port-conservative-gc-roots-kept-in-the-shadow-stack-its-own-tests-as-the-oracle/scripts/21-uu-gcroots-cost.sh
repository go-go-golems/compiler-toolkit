#!/usr/bin/env bash
# 21-uu-gcroots-cost.sh — CTK-024: what -fgc-roots costs. On uu, in the copy tools/bench/uu.sh made (~/ctk-uu/NAME, run
# that first: the same tree), builds (the harness's run: mid, then the native module) ctk-c's micropython-nothrow twice (with the manifest's -fgc-roots=gc_collect, and
# without it) on the throughput CPUs, then times both under tools/uu/timed.sh on the reserved CPU: its perfbench
# workload (16 of tests/perf_bench), ROUNDS rounds alternating the two builds. micropython-nothrow never collects, so
# the build without roots is correct too and the difference is the stores alone. Results:
# ~/ctk-uu/results/LABEL.{txt,state.txt}, copied back to OUT (default the ticket's various/).
#   21-uu-gcroots-cost.sh NAME LABEL [ROUNDS]
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
name=${1:?usage: $0 NAME LABEL [ROUNDS]}; label=${2:?usage: $0 NAME LABEL [ROUNDS]}; rounds=${3:-5}
UU=${UU:-manuel@uu.local}
out=${OUT:-$here/../various}
script='
  set -euo pipefail
  label=$1 rounds=$2
  n="node --conditions=ctk-source --stack-size=4000"
  w=$HOME/ctk-uu/results/$label-work
  rm -rf "${w:?}"; mkdir -p "$w/manifests/micropython"
  m=apps/c/realworld/micropython
  for f in port bench nothrow tests genhdr.ts; do ln -s "$PWD/$m/$f" "$w/manifests/micropython/$f"; done
  python3 -I -c "import json,sys; m=json.load(open(sys.argv[1])); m[\"flags\"]=[f for f in m[\"flags\"] if not f.startswith(\"-fgc-roots\")]; json.dump(m,open(sys.argv[2],\"w\"))" $m/manifest.json "$w/manifests/micropython/manifest.json"
  (cd apps/c && $n realworld/realworld.ts run micropython --programs micropython-nothrow --no-reference --work "$w/roots" > "$w/build-roots.txt" 2>&1 || true)
  (cd apps/c && $n realworld/realworld.ts run micropython --programs micropython-nothrow --no-reference --work "$w/noroots" --manifests "$w/manifests" > "$w/build-noroots.txt" 2>&1 || true)
  host=$PWD/apps/c/out/native/ctkc-wasi
  root=$w/root; mkdir -p "$root/tests"
  cp -r "$CTK_THIRD_PARTY/micropython-1.29.0/micropython-1.29.0/tests/perf_bench" "$root/tests/"
  cp $m/bench/perfbench.py "$root/"
  cat > "$w/rounds.sh" <<EOS
set -eu
for r in \$(seq $rounds); do
  for v in roots noroots; do
    s=\$(date +%s%N)
    "$host" --dir "$root" "$w/\$v/micropython/micropython-nothrow/ctkc.so" micropython perfbench.py tests/perf_bench 1000 1000 1 > "$w/\$v.out"
    e=\$(date +%s%N)
    echo "\$r \$v \$(( (e - s) / 1000000 )) ms"
  done
done
EOS
  bash tools/uu/timed.sh "$HOME/ctk-uu/results/$label" bash "$w/rounds.sh" | tee "$HOME/ctk-uu/results/$label.txt"
  cmp "$w/roots.out" "$w/noroots.out" && echo "same output" | tee -a "$HOME/ctk-uu/results/$label.txt"
'
ssh -o BatchMode=yes "$UU" ". ~/ctk-uu/env; cd ~/ctk-uu/$name && $(printf '%q ' bash -c "$script" 21.sh "$label" "$rounds")"
mkdir -p "$out"
rsync -a "$UU:ctk-uu/results/$label."{txt,state.txt} "$out/"
echo "results: $out/$label.{txt,state.txt}"
