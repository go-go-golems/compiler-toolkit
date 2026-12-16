"""Read matching timing and diagnostic records, validating population and evidence identity.

Usage: python3 scripts/02-results.py stock:r10548 columns:r10566 ...
One order statistic per fresh process. The same three peaks occupy each process.
"""
import hashlib
import json
import sys
from collections import defaultdict
from pathlib import Path
from statistics import median

scripts = Path(__file__).resolve().parent
sources = scripts.parent/'sources'
sha = hashlib.sha256((scripts/'01-workload.mjs').read_bytes()).hexdigest()
engines = ['heap', 'vm', 'native']
phases = ['allocated', 'compacted', 'traversed', 'released']
n = 668*256
versions = {}
def check(rows, arch, mode):
    grouped = defaultdict(list)
    for r in rows:
        assert (r['source'], r['arch'], r['mode']) == (sha, arch, mode)
        assert r['node'] == versions.setdefault(arch, r['node'])
        grouped[r['engine']].append(r)
    heap = grouped['heap']
    assert [r['phase'] for r in heap] == ['empty'] + phases*3
    assert heap[0]['heap']['objects'] == 0
    for i,r in enumerate(heap[1:]):
        cycle, j = divmod(i, len(phases))
        h = r['heap']
        assert r['n'] == n and r['cycle'] == cycle
        assert (h['objects'],h['usedWords']) == ([2*n,n,n,0][j],[6*n,3*n,3*n,0][j])
        assert h['capacityWords'] == 6*n and h['allocations'] == (cycle+1)*2*n
        assert h['movedWords'] == (cycle+(j>0))*3*n
        if j==2:
            assert int(r['sum']) == sum(range(n))
    for engine in engines[1:]:
        r, = grouped[engine]
        assert (r['width'],r['count'],r['sum']) == (256,43,sum(range(256)))
        assert r['after']['usedWords'] == r['before']['usedWords']
        assert r['after']['allocations']-r['before']['allocations'] >= 43*256
        assert (r['invocations']>0)==(engine=='native')
    return grouped

def timed(label):
    rows = [json.loads(x) for x in (sources/f'perf05-{label}.jsonl').read_text().splitlines()]
    revision, = {r['revision'] for r in rows}
    assert all(r['label']=='perf05-'+label and 'memory' not in r for r in rows)
    orders = defaultdict(list)
    for r in rows:
        orders[int(r['order'])].append(r)
    assert list(orders) == list(range(len(engines)))
    result = defaultdict(list)
    for i,group in orders.items():
        by = check(group, 'x64', 'timed')
        assert list(by) == engines[i:]+engines[:i]
        for phase in phases:
            result[phase].append(median(r['wall_us'] for r in by['heap'] if r['phase']==phase))
        result['three-peaks'].append(sum(r['wall_us'] for r in by['heap'][1:]))
        for engine in engines[1:]:
            result[engine].append(by[engine][0]['wall_us'])
    print('timing',label,revision,versions['x64'],'process samples (ms), median, ratio to control')
    return result

def memory(request,arch):
    text = (sources/f'{request}-{arch}.txt').read_text()
    rows = [json.loads(x.split('| ',1)[1]) for x in text.splitlines() if ' | {"engine"' in x]
    assert all('wall_us' not in r for r in rows)
    by = check(rows,arch,'diagnostic')
    print('diagnostic',request,arch,versions[arch],'median MiB, peaks per process')
    print('phase','heapUsed','arrayBuffers','physical','rss','anonymous','pss',sep='\t')
    for phase in ['empty',*phases]:
        values = [r['memory'] for r in by['heap'] if r['phase']==phase]
        print(phase,*[round(median(r[key] for r in values)/2**20,3) for key in
                      ['heapUsed','arrayBuffers','physical','rss','anonymous','pss']],sep='\t')

control = None
for spec in sys.argv[1:]:
    label,request = spec.split(':')
    data = timed(label)
    if control is None:
        control = data
    for phase,values in data.items():
        print(phase,*[round(v/1000,3) for v in values],round(median(values)/1000,3),
              round(median(v/c for v,c in zip(values, control[phase])),3),sep='\t')
    for arch in ['x64','arm64']:
        memory(request,arch)
