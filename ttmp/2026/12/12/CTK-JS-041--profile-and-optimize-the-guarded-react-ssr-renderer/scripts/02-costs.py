"""Apply the JS-023 edge reader and JS-027 symbol mapping to a single native binary."""
from collections import Counter
from pathlib import Path
import json, re, runpy, sys
s = Path(__file__).resolve().parent
variant, old = sys.argv[1:]
w = s / 'work' / variant
sys.argv = sys.argv[:1]  # 07-cost.py uses argv for its own report
costs = runpy.run_path(str(Path(old)/'07-cost.py'))['costs']
names = json.loads((w/'react-ssr200.so.names.json').read_text())
cycles, samples = Counter(), Counter()
for line in (w/'samples.txt').read_text().splitlines():
    period, ip, sym, dso = line.split(maxsplit=3)
    name = re.sub(r'__ctkw_f(\d+)',lambda m:names[int(m[1])],sym)
    cycles[name] += int(period)
    samples[name] += 1
ir, calls, edges = costs(str(w/'react-ssr200'))
with (s.parent/'sources'/f'{variant}.self.tsv').open('w') as f:
    print('symbol','samples','cycles','cyclePercent','selfIr',sep='\t',file=f)
    print('TOTAL',samples.total(),cycles.total(),100,ir.total(),sep='\t',file=f)
    for name in sorted(cycles.keys() | ir.keys(), key=lambda k:(-cycles[k],-ir[k],k)):
        print(name,samples[name],cycles[name],round(100*cycles[name]/cycles.total(),3),ir[name],sep='\t',file=f)
with (s.parent/'sources'/f'{variant}.edges.tsv').open('w') as f:
    print('caller','callee','calls','inclusiveIr',sep='\t',file=f)
    for (caller,callee),n in edges.most_common():
        print(caller,callee,calls[caller,callee],n,sep='\t',file=f)
