#!/bin/bash
set -eu
s=$(realpath "$(dirname "$0")")
p=$(realpath ttmp/2026/12/11/CTK-JS-023--*/scripts/pinned)
w=$s/work
mkdir -p "$w"
export TMPDIR=$w CTK_THIRD_PARTY=$p CTK_JS_NODE=/home/manuel/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node
b=$w/react-ssr6
node --conditions=ctk-source --stack-size=4000 --max-old-space-size=8192 ttmp/2026/12/10/CTK-JS-017*/scripts/v8c-07-build-native.ts "$w" "$p/react-ssr6.js" "$p/react-ssr.json"
valgrind --tool=callgrind --callgrind-out-file="$b.cg" "$w/native/ctkc-wasi" "$b.so" program >"$b.actual"
diff "$p/react-ssr6.expected" "$b.actual"
python3 - "$p" "$b" <<'PY'
import sys,runpy,pathlib
_,p,b=sys.argv
sys.argv=sys.argv[:1]
a,n,c=runpy.run_path(p+'/../07-cost.py')['costs'](b)
out=pathlib.Path(b).parents[2]/'sources'
with (out/'profile.tsv').open('w') as f:
    print('symbol','selfIr',sep='\t',file=f)
    print('total',sum(a.values()),sep='\t',file=f)
    for k,v in a.most_common(): print(k,v,sep='\t',file=f)
with (out/'edges.tsv').open('w') as f:
    print('caller','target','calls','inclusiveIr',sep='\t',file=f)
    for (i,j),v in c.most_common(): print(i,j,n[i,j],v,sep='\t',file=f)
PY
