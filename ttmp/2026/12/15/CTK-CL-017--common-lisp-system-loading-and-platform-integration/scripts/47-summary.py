"""Audit a complete uu rotation before reporting its phase and process metrics.
Usage: python3 scripts/47-summary.py [sources/cl17-systems.jsonl]
"""
from collections import defaultdict
import json
from pathlib import Path
from statistics import median
import sys

out = Path(__file__).resolve().parents[1] / 'sources'
path = Path(sys.argv[1]) if len(sys.argv)>1 else out/'cl17-systems.jsonl'
rows = [json.loads(line) for line in path.read_text().splitlines()]
engines = ['vm','native','selected','sbcl']
phases = {
    'cold':'ready bootstrap cold first second finish artifacts',
    'restore':'ready first repeat second steady batch finish',
    'warm':'ready bootstrap warm first repeat second edit edited-first edited-second steady batch finish',
}
sources = ['package','ops','reader']
runs = defaultdict(list)
for r in rows:
    runs[r['rotation'],r['engine'],r['role']].append(r)
rounds = range(len(engines))
assert list(runs)==[(i,e,role) for i in rounds for e in engines[i:]+engines[:i] for role in phases]
assert len({(r['commit'],r['label']) for r in rows})==1
print(rows[0]['commit'], rows[0]['label'],len(rows),'rows',len(runs),'processes')
summary = {}
for key,data in runs.items():
    i,e,role = key
    assert all(r['order']==(engines.index(e)-i)%len(engines) for r in data)
    assert [r['phase'] for r in data if r['phase']!='calibrate']==phases[role].split()
    phase = {r['phase']:r for r in data}
    assert phase['ready']['wall_us']>0 and phase['finish']['process_cpu_us']>0
    start = 43 if role=='restore' else 41
    assert (phase['first']['result'],phase['second']['result'])==(start,start+1)
    if role!='restore':
        assert phase['bootstrap']['asdf']=='3.3.7.3'
    if role=='warm':
        assert (phase['edited-first']['result'],phase['edited-second']['result'])==(42,44)
    for r in data:
        name = r['phase']
        if 'result' not in r:
            continue
        assert r['compile_actions']=={'cold':sources,'edit':sources[1:]}.get(name,[])
        assert r['load_actions']=={'cold':sources,'warm':sources,'edit':sources[1:]}.get(name,[])
        if e=='vm':
            assert not r['native_invocations']
        if e in ('native','selected') and name not in ('cold','warm','edit','repeat'):
            assert r['native_invocations']>0
    # The counter survives every calibration call. Reconstruct all sums
    # using a difference of two triangular numbers.
    if role!='cold':
        samples = [r for r in data if r['phase']=='calibrate']
        n = phase['batch']['calls']
        assert samples and n==2**(len(samples)-1)
        step = 2 if role=='warm' else 1
        used = 0
        for row,count in list(zip(samples,(2**k for k in range(len(samples)))))+[(phase['steady'],n)]:
            total = lambda x: 44*x + step*x*(x+1)//2
            assert row['result']==total(used+count)-total(used)
            used += count
    summary[key] = phase

def extent(numbers):
    return f'{median(numbers):.3f} [{min(numbers):.3f}..{max(numbers):.3f}]'

for engine in engines:
    version, = {r['version'] for r in rows if r['engine']==engine}
    print(engine,version)
    for role,order in phases.items():
        series = [summary[i,engine,role] for i in rounds]
        def show(label,measure):
            print(role,label,extent([measure(p) for p in series]))
        startup = order.split()[:order.split().index('first')+1]
        show('ready through first answer ms',lambda p:sum(p[k]['wall_us'] for k in startup)/1000)
        for name in order.split():
            if 'wall_us' in series[0][name] and name!='steady':
                show(name+' wall ms',lambda p:p[name]['wall_us']/1000)
                if 'cpu_us' in series[0][name]:
                    show(name+' CPU ms',lambda p:p[name]['cpu_us']/1000)
            if name in ('cold','warm','repeat','edit'):
                for field in ['compile_cpu_us','load_cpu_us']:
                    show(name+' '+field,lambda p:p[name][field])
            if name in ('finish','artifacts'):
                for field in ['peak_rss_kib','minor_faults','major_faults','process_cpu_us',
                              'save_to_exit_us','image_bytes','artifact_bytes','cache_bytes']:
                    if field in series[0][name]:
                        show(field,lambda p:p[name][field])
        if role!='cold':
            show('batch count',lambda p:p['batch']['calls'])
            for field in ['wall_us','cpu_us','bytes_consed','allocations','collections','instructions','native_invocations']:
                if field in series[0]['steady']:
                    factor = 1000 if field.endswith('_us') else 1
                    show(field.replace('_us','_ns')+'/call',lambda p:factor*p['steady'][field]/p['batch']['calls'])
        if engine!='sbcl':
            end = 'second' if role=='cold' else 'steady'
            for field in ['used_words','linked','linked_bytes','live_native_bytes','programs']:
                show(end+' '+field,lambda p:p[end][field])

for role in phases:
    for engine,base in [('selected','native'),('selected','vm'),('native','vm'),('vm','sbcl')]:
        for op in ([role] if role=='cold' else ['ready','steady','repeat']):
            def elapsed(i,e):
                run = summary[i,e,role]
                return run[op]['wall_us']/(run['batch']['calls'] if op=='steady' else 1)
            print(role,op,engine+'/'+base,extent([elapsed(i,engine)/elapsed(i,base) for i in rounds]))
