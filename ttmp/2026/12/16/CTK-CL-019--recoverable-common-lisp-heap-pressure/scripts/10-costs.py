"""Check each timed input against the separately qualified worker. Report paired ratios."""
from collections import defaultdict
from hashlib import sha256
import json
from pathlib import Path
import re
from statistics import median
import sys

here = Path(__file__).resolve().parent
sources = here.parent / 'sources'
inventory = json.loads((here / '08-timing' / 'sources.json').read_text())
proof = (sources / '39-workers-raw.txt').read_text()
variants = {'A': ('before', 'unlimited'), 'B': ('before', 'bounded'),
            'C': ('candidate', 'unlimited'), 'D': ('candidate', 'bounded')}
cases = [('vm', 'SUM-KERNEL'), ('vm', 'LIST-KERNEL'), ('vm', 'CONS'),
         ('native', 'SUM-KERNEL'), ('native', 'LIST-KERNEL')]
orders = ('ABDC', 'BCAD', 'CDBA', 'DACB')
phases = ('first', 'warm', 'sample')
size = 256
qualified = {}
probes = set()


def check(row):
    variant, backend, name = row['variant'], row['backend'], row['name']
    version, budget = variants[variant]
    assert (row['version'], row['budget']) == (version, budget)
    assert (backend, name) in cases
    assert row['source'] == inventory[version]
    inputs = [row['driver'], row['fixture'], row['source']['sha256'], budget, backend]
    assert sha256('|'.join(inputs).encode()).hexdigest() == row['fingerprint']
    assert row['capacity'] == 16384
    assert row['maxWords'] == (32768 if budget == 'bounded' else 2**53 - 1)
    assert row.get('protected') == (None if version == 'before' else 44 if variant == 'D' else 0)
    reps = row['repetitions']
    assert row['calls'] == reps * (size if name == 'CONS' else 1)
    assert row['checksum'] == reps * size * (size - 1) // 2
    assert row['allocations'] == (0 if name == 'SUM-KERNEL' else reps * size)
    assert row['words'] == 3 * row['allocations']
    assert (row['entries'] > 0) == (backend == 'native')
    return row['fingerprint'], row['node']


for line in re.findall(r'^\s*\| (\{"label".*\})$', proof, re.M):
    r = json.loads(line)
    key = r['variant'], r['backend']
    assert r['mode'] == 'probe' and 'wallMs' not in r and 'cpuUs' not in r
    assert r['repetitions'] == 1
    assert qualified.setdefault(key, check(r)) == check(r)
    signature = (*key, r['name'], r['phase'])
    assert signature not in probes
    probes.add(signature)
assert probes == {(v, b, n, p) for v in variants for b, n in cases for p in phases}
assert len({f for f, node in qualified.values()}) == len(qualified)
print('Qualified', len(probes), 'observations for', len(qualified), 'separate workers')
for (v, b), (digest, node) in sorted(qualified.items()):
    print(v, b, node, digest)


def batches(file):
    rows = [json.loads(line) for line in file.read_text().splitlines()]
    pilots, measured = defaultdict(list), defaultdict(list)
    for r in rows:
        v, b, n = r['variant'], r['backend'], r['name']
        assert r['label'] == file.stem
        assert qualified[v, b] == check(r)
        if r['mode'] == 'pilot':
            pilots[b, n, v].append(r)
        else:
            assert r['mode'] == 'measure' and orders[r['block']][r['position']] == v
            measured[b, n, r['block'], v].append(r)
    assert len(pilots) == len(cases)*len(variants)
    assert len(measured) == len(pilots)*len(orders)
    print(file.stem, 'revisions', sorted({r['gateRevision'] for r in rows}), 'records', len(rows))
    for b, n in cases:
        for v in variants:
            first, *pilot = pilots[b, n, v]
            assert first['phase'] == 'first' and first['repetitions'] == 1
            assert [p['repetitions'] for p in pilot] == [2**i for i in range(len(pilot))]
            assert all(p['phase'] == 'pilot' and p['wallMs'] < 100 for p in pilot[:-1])
            assert pilot[-1]['phase'] == 'pilot' and pilot[-1]['wallMs'] >= 100
        count = max(pilots[b, n, v][-1]['repetitions'] for v in variants)
        for i in range(len(orders)):
            run = {}
            for v in variants:
                series = measured[b, n, i, v]
                assert tuple(r['phase'] for r in series) == phases
                assert [r['repetitions'] for r in series] == [1, count, count]
                first, warm, sample = series
                run[v] = dict(
                    us=sample['wallMs']*1000/sample['calls'], cpu=sample['cpuUs']/sample['calls'],
                    first=first['wallMs']*1000/first['calls'], warmRatio=sample['wallMs']/warm['wallMs'],
                    reps=count, calls=sample['calls'], gc=sample['collections'], wall=sample['wallMs'],
                    entries=sample['entries'], words=sample['words'], live=sample['live'])
            yield (b, n), run


def report(groups):
    for b, n in cases:
        runs = groups[b, n]
        series = [row for run in runs for row in run.values()]
        print(f'{b} {n}: {len(runs)} rounds, {sum(r["wall"] < 100 for r in series)}/{len(series)} samples < 100ms')
        for key in ('reps', 'calls', 'words', 'entries', 'gc', 'live'):
            print(f'  {key}: {sorted({r[key] for r in series})}', end='')
        print()
        for key in ('us', 'cpu', 'first', 'warmRatio'):
            values = [median(run[v][key] for run in runs) for v in variants]
            print(f'  {key:>10} A B C D:', ' '.join(f'{x:.4f}' for x in values))
        for num, den in ('DC', 'CA', 'DB', 'BA'):
            times = [100*(run[num]['us']/run[den]['us']-1) for run in runs]
            cpu = [100*(run[num]['cpu']/run[den]['cpu']-1) for run in runs]
            print(f'  {num}/{den}: {median(times):+.2f}% [{min(times):+.2f},{max(times):+.2f}]'
                  f' CPU {median(cpu):+.2f}% rounds', ' '.join(f'{x:+.2f}' for x in times))


data = defaultdict(list)
for path in sys.argv[1:]:
    for case, run in batches(Path(path)):
        data[case].append(run)
report(data)
