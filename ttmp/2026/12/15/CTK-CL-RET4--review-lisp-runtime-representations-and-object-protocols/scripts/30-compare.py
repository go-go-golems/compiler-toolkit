"""Compare repeated samples of the same source and dispatch workload on uu."""
from collections import defaultdict
from pathlib import Path
from statistics import median
import csv
import json
import sys

root = Path(__file__).resolve().parents[1] / 'sources'
names = ['ordinary', 'combined', 'unrelated', 'layout', 'ancestor', 'ancestor-plan']
labels = sys.argv[1:] or ['base', 'orders']
observed = {}
for label in labels:
    path = root / ('ret4-select-' + label + '.jsonl')
    groups = defaultdict(dict)
    rows = [json.loads(line) for line in path.read_text().splitlines()]
    assert len({r['commit'] for r in rows}) == 1
    for row in rows:
        assert row['mode'] == 'two' and row['label'] == path.stem
        group = groups[row['name']]
        assert row['round'] not in group
        group[row['round']] = row
    assert set(groups) == set(names)
    assert all(set(g) == set(range(4)) for g in groups.values())
    observed[label] = groups

columns = 'n checksum hits misses invalidations comparisons allocations collections retainedWords settledWords'.split()
table = csv.writer(sys.stdout, lineterminator='\n')
table.writerow(['name', 'label', 'ms', 'min_ms', 'max_ms', 'paired_speedup', 'settle_ms'] + columns)
for name in names:
    for label in labels:
        rows = observed[label][name]
        base = observed[labels[0]][name]
        assert all((rows[i]['checksum'], rows[i]['n']) == (base[i]['checksum'], base[i]['n']) for i in rows)
        samples = [r['elapsed'] for r in rows.values()]
        ratios = [base[i]['elapsed'] / rows[i]['elapsed'] for i in rows]
        times = [median(samples), min(samples), max(samples), median(ratios), median(r['settleMs'] for r in rows.values())]
        table.writerow([name, label] + [f'{x:.3f}' for x in times] +
                       [median(r[key] for r in rows.values()) for key in columns])
