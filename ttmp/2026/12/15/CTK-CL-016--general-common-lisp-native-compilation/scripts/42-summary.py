"""Reduce a completed 41-measure run. No timing on the analysis machine."""
from pathlib import Path
from statistics import median, geometric_mean
import sys
import json
import hashlib

HERE = Path(__file__).resolve().parent
rows = [json.loads(line) for line in (HERE.parent / 'sources' / (sys.argv[1] + '.jsonl')).read_text().splitlines()]
engines = ['vm', 'general', 'calls', 'combined', 'baseline', 'sbcl']
names = 'numeric counter visitor parser wide escaped bytes defaults'.split()
digest = hashlib.sha256((HERE / '40-program.lisp').read_bytes()).hexdigest()
assert {r['source'] for r in rows} == {digest}
print('commit', {r['commit'] for r in rows}, 'source', digest, 'rows', len(rows))
print('versions', {r['version'] for r in rows})
def series(engine, phase, name=None, role='program', mode='time'):
    return sorted([r for r in rows if r['engine'] == engine and r['phase'] == phase and r.get('name') == name
                   and r['role'] == role and r['mode'] == mode], key=lambda r:r['order'])
def metric(engine, phase, field, role='program'):
    return [r[field] for r in series(engine, phase, role=role)]
def extent(values):
    return f'{median(values):.2f} [{min(values):.2f}..{max(values):.2f}]'
def per_call(r, key='wall_us'):
    return (r[key] if key in r else r['counters'][key]) / r['count']
steady = {(e, name):series(e, 'steady', name) for e in engines for name in names}
rounds = 1 if sys.argv[1].endswith('-pilot') else len(engines)
for name in names:
    checks = set()
    for engine in engines:
        cases = steady[engine, name]
        assert [r['order'] for r in cases] == list(range(rounds))
        for r in cases:
            assert r['n'] == 256 and r['checksum'] % r['count'] == 0
            checks.add(r['checksum']//r['count'])
            if engine not in ['vm', 'sbcl']:
                assert sum(r['requests'].values()) == r['counters']['regions']
    assert len(checks) == 1, (name, checks)
    print('checksum', name, checks.pop())
print('cold phases, wall ms median [min..max], sizes in bytes')
for engine in ['vm', 'sbcl']:
    print(engine, 'compile + write', extent([x/1000 for x in metric(engine, 'build','wall_us','compiler')]),
          'artifact', sorted(set(metric(engine, 'build','artifact_bytes','compiler'))))
for engine in engines:
    phases = ['startup', 'load', 'first']
    print(engine, 'startup/load/first', *(extent([x/1000 for x in metric(engine, phase, 'wall_us')]) for phase in phases),
        'RSS KiB', extent(metric(engine, 'process', 'rss_kib')),
        'images', sorted({r.get('counters', {}).get('bytes', 0) for r in series(engine, 'load')}))
print('steady wall us per batch')
print('name', *engines)
for name in names:
    print(name, *(extent([per_call(r) for r in steady[e,name]]) for e in engines))
for e in engines:
    print('median steady CPU us, logical allocated bytes, GC count, instructions and host calls per batch', e)
    for name in names:
        fields = 'cpu_us allocated_bytes gc_count instructions'.split() + ([] if e == 'sbcl' else ['host_calls'])
        print(name, *(round(median(per_call(r, k) for r in steady[e,name]), 4) for k in fields))
for engine in ['general','calls','combined','baseline']:
    cols = 'entries regions steps fast misses kernelHits kernelMisses wordsIn wordsOut'.split()
    print('native', engine, *cols)
    for name in names:
        cases = steady[engine, name]
        print(name, *(round(median(per_call(r,k) for r in cases), 3) for k in cols))
print('paired ratios, numerator / denominator, median of per-case paired ratios then geometric mean across cases')
for e, ref in [('general','vm'), ('calls','general'), ('combined','calls'), ('combined','vm'),
               ('baseline','combined'), ('baseline','vm'), ('vm','sbcl'), ('combined','sbcl')]:
    ratios = [[per_call(a)/per_call(b) for a,b in zip(steady[e,n], steady[ref,n])] for n in names]
    centers = [median(row) for row in ratios]
    print(e, '/', ref, *(f'{x:.4f}' for x in centers), 'train %.4f held %.4f all %.4f'%(
        geometric_mean(centers[:4]), geometric_mean(centers[4:]), geometric_mean(centers)),
        'faster', sum(x < 1 for row in ratios for x in row), '/', len(names)*rounds)
print('separate instrumented profiles in ms, totals include nested steps')
for engine, role, phase in [('vm','compiler','build'),('baseline','program','load'),('combined','program','load')]:
    row, = series(engine, phase, role=role, mode='profile')
    print(engine, phase, round(row['wall_us']/1000, 2))
    for key, group in row['stages'].items():
        if key.startswith('stage/'):
            print(key, group['runs'], round(group['total'],3), round(group['self'],3))
        elif group['changes']:
            print('changed', key, group['changes'], '/', group['runs'])
