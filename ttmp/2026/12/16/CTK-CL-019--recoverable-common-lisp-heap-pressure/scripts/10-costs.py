"""Check each timed input against the separately qualified worker. Report paired ratios."""
from collections import defaultdict
from hashlib import sha256
import json
from pathlib import Path
import re
from statistics import median
import sys

inventory_file, proof_file, file = map(Path, sys.argv[1:])
inventory = json.loads(inventory_file.read_text())
proof = proof_file.read_text()
direct = '"backend": "host"' in proof
paired = 'inert' if '"budget": "inert"' in proof else 'bounded'
variants = {'A': ('before', 'unlimited'), 'B': ('before', paired),
            'C': ('candidate', 'unlimited'), 'D': ('candidate', paired)}
cases = [('host', 'CONS')] if direct else [
    ('vm', 'SUM-KERNEL'), ('vm', 'LIST-KERNEL'), ('vm', 'CONS'),
    ('native', 'SUM-KERNEL'), ('native', 'LIST-KERNEL')
]
orders = ('ABDC', 'BCAD', 'CDBA', 'DACB')
size = 256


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
    assert row.get('protected') == (None if version == 'before' else 44 if budget == 'bounded' else 0)
    reps = row['repetitions']
    assert row['calls'] == reps * (size if name == 'CONS' else 1)
    assert row['checksum'] == reps * size * (size - 1) // 2
    assert row['allocations'] == (0 if name == 'SUM-KERNEL' else reps * size)
    assert row['words'] == 3 * row['allocations']
    assert (row['entries'] > 0) == (backend == 'native')
    return row['fingerprint'], row['node']


def qualify(proof):
    probes, qualified = set(), {}
    phases = ('first', 'warm', 'sample')
    if '"phase": "sample-1"' in proof:
        phases = ('first', 'warm', *(f'sample-{i}' for i in range(1, 7)))
    for line in re.findall(r'^\s*\| (\{"label".*\})$', proof, re.M):
        r = json.loads(line)
        key = r['variant'], r['backend']
        assert r['mode'] == 'probe' and 'wallMs' not in r and 'cpuUs' not in r
        assert r['repetitions'] == 1
        identity = check(r)
        assert qualified.setdefault(key, identity) == identity
        signature = (*key, r['name'], r['phase'])
        assert signature not in probes
        probes.add(signature)
    assert probes == {(v, b, n, p) for v in variants for b, n in cases for p in phases}
    assert len({f for f, node in qualified.values()}) == len(qualified)
    print('Qualified', len(probes), 'observations for', len(qualified), 'separate workers')
    for (v, b), (digest, node) in sorted(qualified.items()):
        print(v, b, node, digest)
    return qualified, phases


def batches(file, qualified, phases):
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
    assert len(pilots) == (0 if direct else len(cases)*len(variants))
    assert len(measured) == len(cases)*len(variants)*len(orders)
    print(file.stem, 'revisions', sorted({r['gateRevision'] for r in rows}), 'records', len(rows))
    for b, n in cases:
        if direct:
            count = 4096  # Prespecified from the fastest direct call in the original six-batch run.
        else:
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
                assert [r['repetitions'] for r in series] == [1] + [count]*(len(phases)-1)
                first, warm, *samples = series
                # Each process contributes one late median, including the one-sample control.
                early = median(r['wallMs'] for r in samples[:3])
                late = median(r['wallMs'] for r in samples[-3:])
                cpu = median(r['cpuUs'] for r in samples[-3:])
                sample = samples[0]
                for key in ('calls', 'collections', 'entries', 'words'):
                    assert len({r[key] for r in samples}) == 1
                run[v] = dict(
                    us=late*1000/sample['calls'], cpu=cpu/sample['calls'],
                    first=first['wallMs']*1000/first['calls'], warmRatio=late/warm['wallMs'],
                    lateEarly=late/early, early=early*1000/sample['calls'],
                    reps=count, calls=sample['calls'], gc=sample['collections'],
                    wall=[r['wallMs'] for r in samples],
                    entries=sample['entries'], words=sample['words'], live=sample['live'])
            yield (b, n), run


def report(groups):
    for b, n in cases:
        runs = groups[b, n]
        series = [row for run in runs for row in run.values()]
        wall = [t for r in series for t in r['wall']]
        target = 1000 if direct else 100
        print(f'{b} {n}: {len(runs)} rounds, {sum(t < target for t in wall)}/{len(wall)} samples < {target}ms')
        for key in ('reps', 'calls', 'words', 'entries', 'gc', 'live'):
            print(f'  {key}: {sorted({r[key] for r in series})}', end='')
        print()
        keys = ['us', 'cpu', 'first', 'warmRatio']
        if len(wall) > len(series):
            keys.extend(['early', 'lateEarly'])
            for i in range(len(series[0]['wall'])):
                drift = [r['wall'][i]*1000/r['calls'] for r in series]
                print(f'    batch {i+1} us, median {median(drift):.4f} range {min(drift):.4f}..{max(drift):.4f}')
        for key in keys:
            values = [median(run[v][key] for run in runs) for v in variants]
            print(f'  {key:>10} A B C D:', ' '.join(f'{x:.4f}' for x in values))
        for num, den in ('DC', 'CA', 'DB', 'BA'):
            times = [100*(run[num]['us']/run[den]['us']-1) for run in runs]
            cpu = [100*(run[num]['cpu']/run[den]['cpu']-1) for run in runs]
            print(f'  {num}/{den}: {median(times):+.2f}% [{min(times):+.2f},{max(times):+.2f}]'
                  f' CPU {median(cpu):+.2f}% rounds', ' '.join(f'{x:+.2f}' for x in times))


qualified, phases = qualify(proof)
data = defaultdict(list)
for case, run in batches(file, qualified, phases):
    data[case].append(run)
report(data)
