"""Reduce one or more Gate timing result sets. Pair only within a label and round."""
import csv
import json
import statistics
import sys
from collections import defaultdict
from pathlib import Path

src = Path(__file__).resolve().parents[1] / 'sources'
output = csv.writer(sys.stdout, lineterminator='\n')
output.writerow(('label workload policy rounds iterations edits checksum median_ms min_ms max_ms '
                 'paired_speedup hits misses comparisons selected replacements invalidations entries '
                 'instructions calls allocations collections retained_words settled_words').split())
for label in sys.argv[1:]:
    rows = [json.loads(line) for line in (src / (label + '.jsonl')).read_text().splitlines()]
    assert len({r['commit'] for r in rows}) == 1
    groups = defaultdict(list)
    baseline = {}
    for row in rows:
        key = row['name'], row['policy']
        groups[key].append(row)
        assert row['round'] == len(groups[key]) - 1
        assert row['hits'] + row['misses'] == row['count'] + row['edits']
        if row['policy'] == 'direct':
            baseline[row['name'], row['round']] = row
    for (name, policy), group in groups.items():
        times, ratios = [], []
        for row in group:
            reference = baseline[name, row['round']]
            for field in ('count', 'edits', 'checksum', 'selected'):
                assert reference[field] == row[field], (name, field, row)
            times.append(row['elapsed'])
            ratios.append(reference['elapsed'] / row['elapsed'])
        stats = [statistics.median(times), min(times), max(times), statistics.median(ratios)]
        metrics = 'hits misses comparisons selected replacements invalidations retained instructions calls allocations collections retainedWords settledWords'
        output.writerow([label, name, policy, len(group), row['count'], row['edits'], row['checksum'],
                         *('%.3f' % v for v in stats),
                         *(statistics.median(r.get(key, r['retainedWords']) for r in group) for key in metrics.split())])
