"""Summarize the unchanged CL-016 comparison at each independent revision.

Only ratios inside one reservation are paired. Check identical source and work
counts across reservations without treating the absolute times as matched.
"""
import hashlib
import json
from pathlib import Path
from statistics import median, geometric_mean
import sys

ticket = Path(__file__).resolve().parents[1]
before = ticket.parent / 'CTK-CL-016--general-common-lisp-native-compilation'
source = hashlib.sha256((before / 'scripts' / '40-program.lisp').read_bytes()).hexdigest()
engines = ['vm','general','calls','combined','baseline','sbcl']
names = 'numeric counter visitor parser wide escaped bytes defaults'.split()
expected = {}

def per_batch(row, key):
    return (row[key] if key in row else row['counters'][key]) / row['count']

def report(path):
    rows = [json.loads(line) for line in path.read_text().splitlines()]
    assert {r['source'] for r in rows} == {source}
    print(path.stem, 'commits', sorted({r['commit'] for r in rows}), 'records', len(rows))
    for line in path.with_suffix('.state.txt').read_text().splitlines():
        if line.startswith(('other CPUs', 'cpu ', 'before:', 'after:')):
            print(line.rstrip())
    cases = {(engine, name): sorted([r for r in rows if r['phase'] == 'steady' and
                                r['engine'] == engine and r['name'] == name], key=lambda r:r['order'])
             for engine in engines for name in names}
    for (engine, name), runs in cases.items():
        assert [r['order'] for r in runs] == list(range(len(engines)))
        for r in runs:
            assert r['n'] == 256
            for key in (['checksum'] if engine in ['vm','sbcl'] else
                        ['checksum','entries','regions','steps','misses','fast','kernelHits','kernelMisses','wordsOut']):
                value = per_batch(r,key)
                identity = (name,key) if key == 'checksum' else (name,engine,key)
                assert expected.setdefault(identity,value) == value, (identity,value)
    print('combined medians per batch, us: name vm combined min max cpu steps requests invocations in out')
    for name in names:
        def times(key, engine='combined'):
            return [per_batch(r,key) for r in cases[engine, name]]
        ns = times('wall_us')
        fields = ['cpu_us','steps','regions','invocations' if 'invocations' in cases['combined',name][0]['counters'] else 'regions','wordsIn','wordsOut']
        print(name, *(round(x,1) for x in [median(times('wall_us','vm')),median(ns),min(ns),max(ns)] +
                     [median(times(k)) for k in fields]))
    for engine, ref in [('general','vm'),('combined','vm'),('calls','general'),('baseline','combined'),('combined','sbcl')]:
        ratios = [[per_batch(x,'wall_us')/per_batch(y,'wall_us') for x,y in zip(cases[engine,n],cases[ref,n])] for n in names]
        mids = [median(r) for r in ratios]
        print(engine, '/', ref, *(round(v,4) for v in mids), 'geo',round(geometric_mean(mids),4),
              'wins',sum(x < 1 for row in ratios for x in row),'of',len(names)*len(engines))
    print('median load ms', {e:round(median(r['wall_us'] for r in rows if r['phase']=='load' and
          r['engine']==e and r['mode']=='time')/1000,3) for e in engines})
    print()

report(before/'sources'/'cl16-paired.jsonl')
for label in sys.argv[1:]:
    report(ticket/'sources'/(label+'.jsonl'))
