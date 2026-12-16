"""Audit the within-reservation crossover design and report elapsed and CPU time per call."""
import json
from hashlib import sha256
from pathlib import Path
from statistics import geometric_mean, median
import sys

ticket = Path(__file__).resolve().parents[1]
source = ticket.parent / 'CTK-CL-016--general-common-lisp-native-compilation' / 'scripts/40-program.lisp'
digest = sha256(source.read_bytes()).hexdigest()
policies = 'vm all skip project both'.split()
work = 'numeric counter visitor parser wide escaped bytes defaults'.split()
comparisons = ['skip/all','project/all','both/skip','both/project','both/all','both/vm']
rounds = range(len(policies))

def report(label):
    path = ticket / 'sources' / (label + '.jsonl')
    rows = [json.loads(row) for row in path.read_text().splitlines()]
    data = {(r['name'], r['round'], r['variant']):r for r in rows}
    assert len(data) == len(rows) == len(policies)**2 * len(work)
    assert {r['label'] for r in rows} == {label}
    assert {r['digest'] for r in rows} == {digest}
    assert len({r['commit'] for r in rows}) == 1
    print('label', label, 'commit',rows[0]['commit'],'rows',len(rows))
    print(path.with_suffix('.state.txt').read_text().rstrip())
    print('microseconds per batch, wall min/median/max and median cpu, logical requests, invocations, inputs, outputs')
    for name in work:
        points = [r for r in rows if r['name'] == name]
        for field in ['n', 'checksum', 'repeats']:
            assert len({r[field] for r in points}) == 1
        for field in 'regions steps entries fast misses kernelHits kernelMisses wordsOut'.split():
            assert len({r[field] for r in points if r['variant'] != 'vm'}) == 1
        for i in rounds:
            assert [data[name,i,p]['position'] for p in policies] == [(j-i)%len(policies) for j in rounds]
        for p in policies:
            trial = [data[name,i,p] for i in rounds]
            for field in ['invocations','wordsIn']:
                assert len({r[field] for r in trial}) == 1
            times = [r['us'] for r in trial]
            assert all(v>0 for v in times)
            print(name,p,*(round(x,1) for x in [min(times),median(times),max(times),median(r['cpu_us'] for r in trial)]),
                  *(trial[0][k] for k in ['regions','invocations','wordsIn','wordsOut']))
    for field in ['us','cpu_us']:
        print(field,'paired per round, medians per workload',*work,'geomean wins total')
        for comparison in comparisons:
            a, b = comparison.split('/')
            ratios = [[data[name,i,a][field]/data[name,i,b][field] for i in rounds] for name in work]
            medians = [median(row) for row in ratios]
            print(comparison,*(round(x,4) for x in medians), round(geometric_mean(medians),4),
                  sum(r < 1 for row in ratios for r in row),len(work)*len(policies))

for label in sys.argv[1:] or ['ret5-factorial']:
    report(label)
