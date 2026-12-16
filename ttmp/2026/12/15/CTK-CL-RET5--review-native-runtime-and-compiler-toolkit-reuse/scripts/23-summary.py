"""Summarize the snapshot timing rows and verify matched observations."""
from collections import Counter, defaultdict
from pathlib import Path
from statistics import median
import json
import sys

root = Path(__file__).resolve().parents[1] / 'sources'
label = sys.argv[1] if len(sys.argv) > 1 else '23-ret5-snapshot'
rows = [json.loads(line) for line in (root / (label + '.jsonl')).read_text().splitlines()]
identities = {(r['revision'], r['arch'], r['node'], r['label']) for r in rows}
assert len(identities) == 1
print('source arch node label', *next(iter(identities)))
cases = ['full', 'prefix', 'span', 'utf8']
routes = ['direct', 'checked']
for route in routes:
    obs = [r for r in rows if r['route'] == route]
    [reference] = [r for r in obs if 'value' in r]
    [compact] = [r for r in obs if 'utf8' in r]
    print(route, 'answer', reference['value'], 'distinct decoded bytes', reference['byteReads'])
    for mode in cases:
        desc = (compact if mode == 'utf8' else reference)[mode]
        print(mode, 'snapshot bytes', desc['bytes'], 'requests', desc['requests'], 'wire bytes', desc['wire'])
    for r in obs:
        if 'form' in r:
            print(r['form'], r['stage'], 'one observation ms', round(r['ms'], 3))
    for stage in ['read', 'invoke-read']:
        group = [r for r in obs if r.get('stage') == stage]
        records = defaultdict(dict)
        for row in group:
            assert row['last'] == reference['value']
            assert row['round'] not in records[row['mode']]
            records[row['mode']][row['round']] = row
        assert set(records) == set(cases)
        assert len({r['count'] for r in group}) == 1
        print(stage, 'batches', len(cases), 'calls per batch', group[0]['count'])
        orders = [[r['mode'] for r in sorted(
            [r for r in group if r['round'] == i], key=lambda r: r['position']
        )] for i in range(len(cases))]
        pairs = Counter(pair for order in orders for pair in zip(order, order[1:]))
        assert pairs == Counter((a, b) for a in cases for b in cases if a != b)
        print('method   us/operation median [min, max]    paired ratio to full')
        for mode in cases:
            batch = records[mode]
            assert {r['position'] for r in batch.values()} == set(range(len(cases)))
            times = [r['us'] for r in batch.values()]
            ratios = [r['us'] / records['full'][i]['us'] for i, r in batch.items()]
            print(f"{mode:8s} {median(times):9.3f} [{min(times):9.3f}, {max(times):9.3f}] {median(ratios):.4f}")
