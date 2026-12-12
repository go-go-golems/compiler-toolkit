#!/usr/bin/env bash
# 05-props-counts.sh WORK — CTK-JS-022: props's instructions per iteration after its bailout (iteration 4,660,587),
# ours-pgo with and without OSR versions, trained at N = 20,000 (the bench's profile): callgrind at N = 6,000,000 and
# 7,000,000, the difference over 1,000,000. Laptop, a count, not a timing.
set -euo pipefail
work=${1:?WORK}; mkdir -p "$work"; work=$(cd "$work" && pwd)
here=$(cd "$(dirname "$0")" && pwd); root=$(git -C "$here" rev-parse --show-toplevel); js=$root/apps/js
export TMPDIR=$work
(echo "const N = 20000;"; cat "$js/bench/props.js") > "$work/props-train.js"
[ -f "$work/props.prof.json" ] || (cd "$js" && node --conditions=ctk-source --stack-size=4000 src/cli.ts profile "$work/props-train.js" -o "$work/props.prof.json" > /dev/null 2>&1)
ir() { valgrind --tool=callgrind --callgrind-out-file=/dev/null "$@" 2>&1 >/dev/null | sed -n 's/.*Collected : //p'; }
for n in 6000000 7000000; do
  (echo "const N = $n;"; cat "$js/bench/props.js") > "$work/props-$n.js"
  (cd "$js" && node --conditions=ctk-source --max-old-space-size=8192 "$here/04-build-native.ts" "$work/props-$n.js" "$work/props.prof.json" "$work/props-$n" "$work")
done
for v in no-osr osr; do
  a=$(ir "$work/native/ctkc-wasi" "$work/props-6000000-$v.so" program); b=$(ir "$work/native/ctkc-wasi" "$work/props-7000000-$v.so" program)
  echo "props $v: Ir N 6000000 $a, N 7000000 $b -> $(( (b - a) / 1000000 )).$(( (b - a) % 1000000 / 100000 )) per iteration after the bailout"
done
