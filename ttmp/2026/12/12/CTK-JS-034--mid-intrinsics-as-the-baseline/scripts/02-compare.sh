#!/bin/bash
# batch bash .../02-compare.sh [policy ...] from the compiler root.
set -eu
s=$(realpath "$(dirname "$0")")
p=$(realpath ttmp/2026/12/11/CTK-JS-023--*/scripts/pinned)
w=$s/work
mkdir -p "$w"
export TMPDIR=$w CTK_THIRD_PARTY=$p CTK_JS_NODE=/home/manuel/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node
if [ "$#" -eq 0 ]; then set -- intrinsic tjs separate extended; fi
for variant in "$@"; do
  b=$w/$variant
  node --conditions=ctk-source --stack-size=4000 --max-old-space-size=8192 "$s/01-build.ts" "$p" "$w" "$variant" >"$b.build"
  cat "$b.build"
  "$w/native/ctkc-wasi" "$b.so" program >"$b.actual"
  diff "$p/react-ssr6.expected" "$b.actual"
  cat "$b.actual"
  stat -c %s "$b.so"
  sha256sum "$b.so"
  if [ "$variant" != intrinsic ] && cmp -s "$w/intrinsic.so" "$b.so"; then continue; fi
  valgrind --tool=callgrind --callgrind-out-file="$b.cg" "$w/native/ctkc-wasi" "$b.so" program >"$b.instrumented"
  diff "$b.actual" "$b.instrumented"
  python3 - "$p" "$b" <<'PY'
import sys,runpy
_,p,b=sys.argv
sys.argv=sys.argv[:1]
a,n,c=runpy.run_path(p+'/../07-cost.py')['costs'](b)
with open(b+'.counts','w') as f:
    print('total',sum(a.values()),sep='\t',file=f)
    for (i,j),v in c.most_common():
        if j in ('SSREnumerate','ForInEnumerate') or i=='SSREnumerate':
            print(i,j,n[i,j],v,sep='\t',file=f)
PY
  cat "$b.counts"
done
