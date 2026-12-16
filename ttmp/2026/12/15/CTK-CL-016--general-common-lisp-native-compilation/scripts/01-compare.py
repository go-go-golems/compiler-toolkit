"""Summarize measurements. No compiler or timing runs."""
from collections import defaultdict
from pathlib import Path
import csv
import json
import sys
from statistics import median

out = csv.writer(sys.stdout, lineterminator='\n')
out.writerow(['width', 'mode', 'median_ns', 'min_ns', 'max_ns', 'paired_vs_pipe', 'rounds'])
groups = defaultdict(dict)
name = sys.argv[1] if len(sys.argv) > 1 else 'cl16-transport'
for line in (Path(__file__).resolve().parents[1] / 'sources' / (name + '.jsonl')).read_text().splitlines():
    row = json.loads(line)
    key = (row['width'], row['mode'])
    assert row['round'] not in groups[key]
    groups[key][row['round']] = row
for (width, mode), by_round in sorted(groups.items()):
    reference = groups[width, 'scalar']
    assert set(by_round) == set(reference) == set(range(6))
    for r, row in by_round.items():
        assert all(row[k] == reference[r][k] for k in ('revision', 'arch', 'node', 'width', 'count', 'checksum'))
    times = [row['ns'] for row in by_round.values()]
    factors = [reference[r]['ns'] / row['ns'] for r, row in by_round.items()]
    out.writerow([width, mode, *[f'{v:.2f}' for v in (median(times), min(times), max(times), median(factors))], len(times)])
