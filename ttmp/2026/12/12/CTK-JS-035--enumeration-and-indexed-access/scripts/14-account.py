"""Summarize the already measured binaries and attribute the largest changes."""
from pathlib import Path
import json, runpy
s = Path(__file__).resolve().parent
w = s/'work'
costs = runpy.run_path(str(next((s.parents[2]/'11').glob('CTK-JS-023--*/scripts/07-cost.py'))))['costs']
def read(name):
    return costs(str(w/name))
base, calls, edges = read('base')
for f in sorted(w.glob('*.build')):
    if not f.stat().st_size or not f.with_suffix('.counts').exists(): continue
    name = f.stem
    a,n,c = read(name)
    print(name, json.loads(f.read_text())['selected'], sum(a.values()), f.with_suffix('.so').stat().st_size,
          f.with_suffix('.actual').read_text().strip(), sep='\t')
    if name=='base': continue
    for k in sorted(a.keys()|base.keys(), key=lambda k:(-abs(a[k]-base[k]),k))[:10]:
        print('self',k,base[k],a[k],a[k]-base[k],sep='\t')
    for k in sorted(n.keys()|calls.keys(),key=lambda k:(-abs(n[k]-calls[k]),k))[:10]:
        print('calls',*k,calls[k],n[k],n[k]-calls[k],sep='\t')
