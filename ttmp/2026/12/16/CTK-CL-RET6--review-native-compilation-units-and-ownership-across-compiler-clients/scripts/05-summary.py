"""Reconstruct the entry study from the uu transcript. Run from any directory.

CL-017/47-summary.py describes a different experiment with an edit, warm
workers and one image per policy. This audit uses one producer for every
restore, exercises a separate batch driver and charges ASDF re-entry last.
"""
from collections import defaultdict
import json
import sys
from pathlib import Path
from statistics import median

directory = Path(__file__).resolve().parents[1]/'sources'
path = Path(sys.argv[1]) if len(sys.argv)>1 else directory/'clret6-units.jsonl'
rows = [json.loads(line) for line in path.read_text().splitlines()]
choices = ['vm', 'native', 'entry', 'functions', 'selected', 'application']
rounds = range(len(choices))
phases = dict(restore='ready first second driver steady batch repeat finish', cold='ready bootstrap cold first second finish')
runs = defaultdict(list)
digests = []
for row in rows:
    if row['phase']=='image':
        assert list(runs)==[('cold', -1, 'vm')]
        digests.append(row['digest'])
    else:
        runs[row['role'], row['rotation'], row['engine']].append(row)

producer = runs.pop(('cold', -1, 'vm'))
assert [r['phase'] for r in producer]==phases['cold'].split()
assert producer[-2]['result']==42 and producer[-1]['image_bytes']>0
digest, = digests
identity, = {(r['label'],r['commit'],r['version']) for r in rows if 'engine' in r}
assert list(runs)==[(role,i,e) for role in phases for i in rounds for e in choices[i:]+choices[:i]]
print(*identity, len(rows), 'records,', len(runs), 'workers + producer')
print('image', digest, producer[-1]['image_bytes'], 'bytes')
statistics = {}
for key, data in runs.items():
    role, i, policy = key
    assert all(r['order']==(choices.index(policy)-i)%len(choices) for r in data)
    names = [r['phase'] for r in data]
    assert [p for p in names if p!='calibrate']==phases[role].split()
    p = {r['phase']:r for r in data}
    cold = role=='cold'
    assert (p['first']['result'],p['second']['result'])==((41,42) if cold else (43,44))
    for r in data:
        if 'result' not in r:
            continue
        expected = ['package','ops','reader'] if r['phase']=='cold' else []
        assert r['compile_actions']==r['load_actions']==expected
        if policy=='vm':
            assert r['linked']==r['native_invocations']==0
        elif r['phase'] not in ('cold','repeat'):
            assert r['native_invocations']>0
    finish = p['finish']
    last = p['second' if cold else 'repeat']
    m = statistics[key] = {
        'through_first_s':sum(r['wall_us'] for r in data[:names.index('first')+1])/1e6,
        'ready_s': p['ready']['wall_us']/1e6, 'first_ms':p['first']['wall_us']/1000,
        'second_ms':p['second']['wall_us']/1000, 'links_before_first':p['first']['linked_before'],
        'links_first':p['first']['linked'], 'first_linked_bytes':p['first']['linked_bytes'],
        'last_links':last['linked'], 'last_released':last['released'], 'last_live_bytes':last['live_native_bytes'],
        'heap_words':last['used_words'], 'process_cpu_s':finish['process_cpu_us']/1e6,
        'peak_mib':finish['peak_rss_kib']/1024, 'minor_faults':finish['minor_faults'],
        'major_faults':finish['major_faults'],
    }
    if cold:
        assert p['bootstrap']['asdf']=='3.3.7.3' and p['cold']['result']==0
        for name in ['bootstrap', 'cold']:
            for k in ['wall','cpu']:
                m[name+'_'+k+'_s'] = p[name][k+'_us']/1e6
    else:
        assert p['driver']['result']==45 and p['repeat']['result']==0
        samples = [r for r in data if r['phase']=='calibrate']
        count = p['batch']['calls']
        assert count==1<<(len(samples)-1) and names[4:4+len(samples)]==['calibrate']*len(samples)
        assert samples[-1]['wall_us']>=100000 and all(r['wall_us']<100000 for r in samples[:-1])
        counter = 45
        for j,r in enumerate(samples+[p['steady']]):
            n = min(1<<j,count)
            assert r['result']==n*counter+n*(n+1)//2
            counter += n
        m.update(driver_ms=p['driver']['wall_us']/1000, driver_links=p['driver']['linked'],
                 batch=count, repeat_s=last['wall_us']/1e6, repeat_cpu_s=last['cpu_us']/1e6,
                 first_and_repeat_s=m['through_first_s']+last['wall_us']/1e6)
        for field in ['wall_us','cpu_us','native_invocations','instructions','allocations','collections']:
            m[field+'_per_call'] = p['steady'][field]/count

def extent(nums):
    return f'{median(nums):.5g} [{min(nums):.5g}, {max(nums):.5g}]'

print('Columns show the median [range] across rotations. The last tables use ratios within each rotation.')
for role in phases:
    samples = lambda name,metric:[statistics[role,i,name][metric] for i in rounds]
    def table(name, keys, metrics, measure):
        print(name,*keys,sep='\t')
        for metric in metrics:
            print(metric,*(extent(measure(k,metric)) for k in keys),sep='\t')
    table(role, choices, statistics[role,0,'vm'], samples)
    pairs = ['native/vm','entry/native','functions/entry','selected/native','application/selected','application/vm']
    def ratios(pair,metric):
        a,b = pair.split('/')
        return [x/y for x,y in zip(samples(a,metric), samples(b,metric))]
    metrics = ['through_first_s','peak_mib','process_cpu_s']
    if role=='restore':
        metrics += ['repeat_s','first_and_repeat_s','wall_us_per_call','cpu_us_per_call']
    table(role+' paired',pairs,metrics,ratios)
