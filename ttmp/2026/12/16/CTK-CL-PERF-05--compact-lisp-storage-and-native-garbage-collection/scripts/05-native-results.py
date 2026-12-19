"""Audit actual Lisp and standalone native controls from a full timing rotation."""
from pathlib import Path
import hashlib
import json
from statistics import median
import sys

scripts = Path(__file__).resolve().parent
sources = scripts.parent/'sources'
digest = hashlib.sha256((scripts/'04-native.mjs').read_bytes()).hexdigest()
label = sys.argv[1] if len(sys.argv)>1 else 'perf05-native'
rows = [json.loads(line) for line in (sources/(label+'.jsonl')).read_text().splitlines()]
profile, = {(r['label'],r['revision'],r['source'],r['node'],r['arch']) for r in rows}
assert profile[0]==label and profile[2]==digest and profile[4]=='x64'
print(*profile)
print('Time in ms, peak in MiB. Ratios are medians of paired samples, not ratios of medians.')
for kind in ['heap','vm','native']:
    modes=['plain','scan']+(['batch'] if kind=='heap' else [])
    choices = [r for r in rows if r['kind']==kind]
    expected = [(str(i),m) for i in range(len(modes)) for m in modes[i:]+modes[:i]]
    assert [(r['order'],r['variant']) for r in choices]==expected
    for r in choices:
        assert r['count']==(668 if kind=='heap' else 43)*256
        assert r['sweeps']==(3 if kind=='heap' else 43)
        assert r['sum']==(668*sum(range(256)) if kind=='heap' else sum(range(256*43)))
        assert (r.get('invocations',0)>0)==(kind=='native')
        assert r.get('extraWords',0)==0
    fields=['setup_us','compile_us','build_us','scan_us','read_us','total_us','peakKiB']
    if kind!='heap':
        fields.insert(1,'bootstrap_us')
    for r in choices:
        r['total_us']=sum(t for f,t in r.items() if f.endswith('_us'))
    reference={}
    for mode in modes:
        print(kind,mode,'field','median','paired ratio','each position',sep='\t')
        for field in fields:
            values=[r[field]/(1024 if field=='peakKiB' else 1000) for r in choices if r['variant']==mode]
            base=reference.setdefault(field, values)
            ratio=median(a/b for a,b in zip(values,base)) if all(base) else None
            print(kind,mode,field,round(median(values),3),round(ratio,3) if ratio else '-',
                  *[round(v,3) for v in values],sep='\t')
assert len(rows)==17
