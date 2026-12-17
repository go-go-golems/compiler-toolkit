"""Audit complete rotations, then compare call-boundary costs within orders."""
from collections import defaultdict
from hashlib import sha256
import json
from math import ceil
from pathlib import Path
import runpy
from statistics import median
import sys

here = Path(__file__).resolve().parent


def audit(spec, data):
    engines, cases, verify = (spec[k] for k in ('engines','cases','verify'))
    src = sha256(spec['program'].read_bytes()).hexdigest()
    rows = [json.loads(line) for line in data.read_text().splitlines()]
    identity, = {(r['label'], r['commit']) for r in rows}
    runs = defaultdict(list)
    for row in rows:
        assert row['source'] == src
        runs[row['mode'], row['order'], row['role'], row['engine']].append(row)
    rounds = range(len(engines))
    wanted = []
    for i in rounds:
        build = ['sbcl','vm'] if i%2 else ['vm','sbcl']
        wanted.extend(('time',i,'compiler',e) for e in build)
        wanted.extend(('time',i,'program',e) for e in engines[i:]+engines[:i])
    wanted.extend([('profile',0,'compiler','vm'),('profile',0,'program','helper'),('profile',0,'program','stack')])
    assert list(runs) == wanted
    print(*identity, src, len(rows), 'rows', len(runs), 'workers')
    print('runtime', sorted({r['version'] for r in rows}))
    measurements = {}
    install = {}
    for (mode,i,role,engine), events in runs.items():
        phases = [r['phase'] for r in events]
        if role == 'compiler':
            assert phases == ['startup','build','built','process']
            continue
        if mode == 'profile':
            assert phases == ['startup','load','loaded','process']
            continue
        assert phases == ['startup','load','loaded','ping']+['first','steady']*len(cases)+['retained','process']
        load, process = events[1], events[-1]
        install[i,engine] = dict(startup_ms=events[0]['wall_us']/1000,load_ms=load['wall_us']/1000,
                                 peak_mib=process['rss_kib']/1024)
        if engine != 'sbcl':
            install[i,engine].update(links=load['counters']['linked'],code_bytes=load['counters']['bytes'])
        order = [cases[0], *(cases[1:] if i%2==0 else reversed(cases[1:]))]
        for k,(name,n) in enumerate(order):
            first, steady = events[4+2*k:6+2*k]
            assert first['count'] == 1
            count = steady['count']
            assert count > 0 and not count & (count-1)
            for r in [first, steady]:
                assert (r['name'],r['n'],r['position']) == (name,n,k)
                verify(engine,name,n,r)
                # Recursive enumeration independently of the driver's iterative
                # Fibonacci and explicit sum. Exact counts also cover wrapper calls.
                def tree(depth):
                    return depth if depth < 2 else tree(depth-1)+tree(depth-2)
                expected = tree(n) if name == 'tree' else n*(n+1)//2 + n*(name=='packet')
                assert r['checksum'] == expected * r['count']
            sample = measurements[i,engine,name,n] = dict(first_us=first['wall_us'],batch=count,
                wall_us=steady['wall_us']/count,cpu_us=steady['cpu_us']/count)
            if engine!='sbcl':
                for field in ['invocations','regions','wordsIn','wordsOut','stackRuns','stackCalls','stackFull','stackPublished']:
                    sample[field] = steady['counters'][field]/count
                assert steady['counters']['linked'] == 0
    return rounds, measurements, install, rows


if __name__ == '__main__':
    spec = runpy.run_path(str(here/'07-calls.py'))
    engines, cases = spec['engines'], spec['cases']
    data = Path(sys.argv[1]) if len(sys.argv)>1 else here.parent/'sources/clperf04-calls.jsonl'
    rounds, measurements, install, _ = audit(spec, data)

    def table(label, deck):
        print(label,*engines,sep='\t')
        for key in deck(0,'stack'):
            line = [key]
            for engine in engines:
                samples = [deck(i,engine).get(key) for i in rounds]
                line.append('-' if None in samples else '%.6g [%.6g,%.6g]'%(median(samples),min(samples),max(samples)))
            print(*line,sep='\t')


    table('setup',lambda i,e:install[i,e])
    for name,n in cases:
        table(name+'-'+str(n),lambda i,e:measurements[i,e,name,n])
    print('case','n','order','control','load_delta_ms','saved_us','speedup','payback_calls',sep='\t')
    for name,n in cases:
        for i in rounds:
            chosen = measurements[i,'stack',name,n]['wall_us']
            for base in ['vm','helper','sbcl']:
                control = measurements[i,base,name,n]['wall_us']
                delay = install[i,'stack']['load_ms'] - install[i,base]['load_ms']
                saved = control - chosen
                crossover = ceil(max(0,delay)*1000/saved) if saved > 0 else 'never'
                print(name,n,i,base,round(delay,4),round(saved,5),round(control/chosen,5),crossover,sep='\t')
