"""Validate and compare a complete CL-022 timing transcript (no clocks)."""
from collections import defaultdict
import hashlib
import json
from math import ceil
from pathlib import Path
from statistics import median
import sys

here = Path(__file__).resolve().parent
out = here.parent/'sources'
path = Path(sys.argv[1]) if len(sys.argv)>1 else out/'cl022-guarded.jsonl'
rows = [json.loads(line) for line in path.read_text().splitlines()]
digest = hashlib.sha256((here/'03-workload.lisp').read_bytes()).hexdigest()
# The two complete designs share builders, arithmetic oracles and clocks.
# Require an exact engine matrix for either and its own mechanism contracts.
helpers = any(r['engine']=='helper' for r in rows)
control, candidate, entry, baseline = (('combined','helper','helper-entry','helper-baseline') if helpers else
                                       ('ordinary','combined','entry','baseline'))
engines = ['vm',control,candidate,entry,baseline,'sbcl']
rounds = range(len(engines))
# Recompute each mathematical answer by direct enumeration, independently
# of the formulas in the sweep and the two compilers.
def expected(name,n):
    if name in ('inline','numeric'):
        return sum(x*x+(n-x)**2 for x in range(n))
    if name in ('triangular','store'):
        return sum(range(n))
    if name=='simplex':
        return sum(sum(range(i)) for i in range(n))
    if name=='promote':
        return ((1<<62)-1)-((1<<62)-n)+1
    if name=='raster':
        return sum(n*divmod(3*i,5)[0]+i for i in range(n))
    raise ValueError(name)


cases = [('inline',1),('inline',16),('inline',256)]
cases += [(name,256) for name in ('numeric','triangular','simplex','raster','promote','store')]
runs = defaultdict(list)
for r in rows:
    assert r['source']==digest
    runs[r['mode'],r['order'],r['role'],r['engine']].append(r)
identity, = {(r['label'],r['commit']) for r in rows}
assert len({r['version'] for r in rows if r['engine']!='sbcl'})==1
assert len({r['version'] for r in rows if r['engine']=='sbcl'})==1
wanted = []
for i in rounds:
    for e in (['vm','sbcl'] if i%2==0 else ['sbcl','vm']):
        wanted.append(('time',i,'compiler',e))
    for e in engines[i:]+engines[:i]:
        wanted.append(('time',i,'program',e))
wanted.append(('profile',0,'compiler','vm'))
wanted.extend(('profile',0,'program',e) for e in [control,candidate,baseline])
assert list(runs)==wanted
print(*identity, digest, len(rows),'rows,',len(runs),'workers,',sorted({r['version'] for r in rows}))
stats, setup, timings = {}, {}, {}
for (mode,i,role,engine),records in runs.items():
    names = [r['phase'] for r in records]
    by = {r['phase']:r for r in records}
    version = by['startup']['version']
    assert len({r['version'] for r in records})==1
    process = by['process']
    program = role=='program'
    times = {
        'startup_ms':by['startup']['wall_us']/1000,
        'peak_MiB':process['rss_kib']/1024,
        'cpu_s':process['user_s']+process['system_s'],
        'minor_faults':process['minor_faults'], 'major_faults':process['major_faults'],
    }
    if program:
        assert names==(['startup','load','loaded','process'] if mode=='profile' else
            ['startup','load','loaded','ping']+['first','steady']*len(cases)+['retained','process'])
        initial = by['load']
        times.update(load_ms=initial['wall_us']/1000,load_CPU_ms=initial['cpu_us']/1000)
        if engine!='sbcl':
            times.update(load_links=initial['counters']['linked'],load_bytes=initial['counters']['bytes'])
        if mode=='profile':
            for k,v in sorted(initial['stages'].items(),key=lambda kv:-kv[1]['self']):
                print('profile',engine,k,v['runs'],v['changes'],round(v['self'],3),sep='\t')
            continue
        first, steady = records[4:-2:2], records[5:-2:2]
        order = [cases[0], *(cases[1:] if i%2==0 else reversed(cases[1:]))]
        times['first_work_ms'] = first[0]['wall_us']/1000
        times['load_through_inline1_ms'] = times['load_ms']+times['first_work_ms']
        times['ping_ms'] = by['ping']['wall_us']/1000
        if engine!='sbcl':
            times['first_links'] = sum(r['counters']['linked'] for r in first)
            times['first_bytes'] = sum(r['counters']['bytes'] for r in first)
        setup[i,engine] = times
        for k,((name,n),a,b) in enumerate(zip(order,first,steady)):
            assert a['count']==1
            for r in (a,b):
                count = r['count']
                assert count>0 and count & (count-1)==0
                assert (r['position'],r['name'],r['n'])==(k,name,n)
                assert expected(name,n)*count==r['checksum']
                if engine=='sbcl':
                    continue
                c = r['counters']
                if engine=='vm':
                    assert c['invocations']==0 and r['instructions']>0
                elif name in ('inline','triangular','simplex','raster') and engine!='ordinary':
                    assert c['kernelHits']==count==c['invocations']==c['regions']
                    assert r['requests']['done']==count
                elif name=='numeric':
                    if helpers and engine!=control and not (engine==entry and r is a):
                        assert c['kernelHits']==count==c['invocations']==c['regions']
                        assert c['kernelMisses']==0 and r['requests']['done']==count
                    else:
                        assert c['kernelHits']==n*count and c['invocations']>n*count
                        if helpers and engine==entry:
                            assert c['linked']==2 and c['kernelMisses']==1
                elif name=='promote' and engine!='ordinary':
                    assert c['kernelMisses']==count and c['kernelHits']==0
                else:
                    assert c['kernelHits']==c['kernelMisses']==0
            record = {'first_us':a['wall_us'], 'first_CPU_us':a['cpu_us'],
                      'batch':b['count'], 'batch_ms':b['wall_us']/1000}
            for field in ['wall_us','cpu_us','allocated_bytes','gc_count','gc_cpu_us']:
                record[field] = b[field]/b['count']
            if engine!='sbcl':
                record['instructions'] = b['instructions']/b['count']
                assert b['counters']['linked']==0
                for field in ['entries','regions','invocations','fast','misses','kernelHits','kernelMisses','wordsIn','wordsOut']:
                    record[field] = b['counters'][field]/b['count']
            timings[i,engine,name,n] = record
    else:
        assert names==['startup','build','built','process']
        if mode=='profile':
            continue
        build = by['build']
        times.update(build_ms=build['wall_us']/1000, build_CPU_ms=build['cpu_us']/1000, artifact=build['artifact_bytes'])
        stats[i,engine]=times


def extent(xs):
    return f'{median(xs):.6g} [{min(xs):.6g}, {max(xs):.6g}]'


def table(header, data, columns):
    print(*header, *columns, sep='\t')
    for key in dict.fromkeys(k for col in columns for k in data[0,col]):
        print(key, *(extent([data[i,e][key] for i in rounds]) if key in data[0,e] else '-' for e in columns),sep='\t')


table(['build'],stats,['vm','sbcl'])
table(['deploy'],setup,engines)
for name,n in cases:
    values = {(i,e):timings[i,e,name,n] for i in rounds for e in engines}
    key = name+'-'+str(n)
    table([key],values,engines)
    for e,base in [(candidate,control),(candidate,'vm'),(candidate,'sbcl'),(entry,candidate),(baseline,candidate)]:
        for field in ['wall_us','cpu_us']:
            ratio = [values[i,e][field]/values[i,base][field] for i in rounds]
            print('ratio',key,e+'/'+base,field,extent(ratio),sep='\t')
    # Include the entire extra load cost of the shared program in this
    # single-workload scenario. This is a cost model, not a latency promise.
    for base in [control,'vm']:
        differences, savings, positive = [], [], []
        for i in rounds:
            difference = 1000*(setup[i,candidate]['load_ms']-setup[i,base]['load_ms'])
            saved = values[i,base]['wall_us']-values[i,candidate]['wall_us']
            differences.append(difference)
            savings.append(saved)
            if saved>0:
                positive.append(ceil(max(0,difference)/saved))
        print('repay',key,base,'setup_us',extent(differences),'saved_us',extent(savings),
              'positive',len(positive),'calls',extent(positive) if positive else '-',sep='\t')
