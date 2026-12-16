"""Report per-batch observations. Never execute the compiler on the client."""
from pathlib import Path
from statistics import median
import json

sources = Path(__file__).resolve().parent.parent / 'sources'
versions = ['69cd3fb-projection', '2095bf3-direct']
def rows(version):
    path = sources / ('cl-numbers-' + version + '.jsonl')
    return [json.loads(row) for row in path.read_text().splitlines()]
first, second = map(rows, versions)
assert first and len(first) == len(second)
for a, b in zip(first, second):
    for field in ['name', 'count', 'sum']:
        assert a[field] == b[field], (field, a[field], b[field])

print('workload,count,checksum,before_median_ms,after_median_ms,delta_percent,before_range_ms,after_range_ms')
for name in dict.fromkeys(row['name'] for row in first):
    batch = next(row for row in first if row['name'] == name)
    a, b = [[row['ms'] for row in run if row['name'] == name] for run in (first, second)]
    print(name, batch['count'], batch['sum'], round(median(a), 2), round(median(b), 2),
          round((median(b) / median(a) - 1) * 100, 1),
          *(f'{min(x):.2f}-{max(x):.2f}' for x in [a, b]), sep=',')
