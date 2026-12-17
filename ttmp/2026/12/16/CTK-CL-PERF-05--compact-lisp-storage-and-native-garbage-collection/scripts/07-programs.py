"""Validate each checksum, execution mode, source identity and matched order in the CL-016 sweep."""
from hashlib import sha256
import json
import sys
from pathlib import Path
from statistics import median

scripts = Path(__file__).resolve().parent
input_path = scripts/'../../../15/CTK-CL-016--general-common-lisp-native-compilation/scripts/40-program.lisp'
labels = sys.argv[1:] or ['perf05-programs']
digest = lambda p: sha256(p.read_bytes()).hexdigest()
rows = []

engines = ['vm','native']
variants = ['control','candidate','scan']
names = 'numeric counter visitor parser wide escaped bytes defaults'.split()
startup = ['setup','compile','load','warm']
expected = [(str(k),e,v) for k in range(len(variants)) for e in engines for v in variants[k:]+variants[:k]]
for label in labels:
    run = [json.loads(x) for x in (scripts.parent/'sources'/(label+'.jsonl')).read_text().splitlines()]
    profile, = {(r['label'],r['revision'],r['arch'],r['node'],r['program'],r['worker']) for r in run}
    assert profile[0]==label and profile[2]=='x64'
    assert profile[-2:]==(digest(input_path),digest(scripts/'07-programs.mjs'))
    assert [(r['order'],r['engine'],r['variant']) for r in run]==expected
    print(*profile)
    rows.extend(run)
assert len({r['node'] for r in rows})==1
n = 256
for engine in engines:
    current = [r for r in rows if r['engine']==engine]
    assert all((r['invocations']>0)==(engine=='native') for r in current)
    for r in current:
        for name in names:
            assert r[name]['sum']==sum({
                'numeric':i*i+(n-i)**2,'counter':3*(i+1)+1,'visitor':i+16,'parser':46 if i%2 else 51,
                'wide':i,'escaped':i if i%2 else 0,'bytes':255-i,'defaults':4*i+3 if i%2 else 3*i+1,
            }[name] for i in range(n))
        def subtotal(items):
            return {key:sum(r[phase][key] for phase in items) for key in ['us','allocations','collections']}
        r['execution']=subtotal(names)
        assert (r['execution']['allocations'], r['execution']['collections'])==(20572,16)
        r['phases']=subtotal(startup+names)
    print('engine','phase','variant','median ms','paired ratio','each order, ms','allocations','GC',sep='\t')
    for phase in startup+names+['execution','phases']:
        for v in variants:
            sample = [r[phase] for r in current if r['variant']==v]
            times = [s['us']/1000 for s in sample]
            if v=='control':
                base = times
            print(engine,phase,v,round(median(times),3),round(median(a/b for a,b in zip(times,base)),3),
                  *[round(t,3) for t in times],*[median(s[k] for s in sample) for k in ['allocations','collections']],sep='\t')
