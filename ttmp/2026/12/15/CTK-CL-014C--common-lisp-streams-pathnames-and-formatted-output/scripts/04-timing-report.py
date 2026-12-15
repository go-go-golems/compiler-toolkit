"""Reduce the four timing rounds. The inspection pass includes forced collection."""
import csv
import json
from pathlib import Path
from statistics import median
import sys

sources = Path(__file__).resolve().parent.parent / 'sources'
label = sys.argv[1] if len(sys.argv) > 1 else 'cl-streams-03'
rows = [json.loads(x) for x in (sources / (label + '.jsonl')).read_text().splitlines()]
assert len({(x['commit'], x['forms'], x['checksum'], x['bytes']) for x in rows}) == 1
report = csv.writer(sys.stdout, lineterminator='\n')
report.writerow('kind block bytes forms checksum reads max_ahead held_words next_words allocations collections median_ms range_ms'.split())
for measured in [x for x in rows if x['phase'] == 'inspection']:
    series = [x for x in rows if x['kind'] == measured['kind'] and x['phase'] == 'timing']
    assert [x['round'] for x in series] == [0, 1, 2, 3]
    for field in ('allocations', 'reads', 'block'):
        assert all(x[field] == measured[field] for x in series)
    ts = [x['ms'] for x in series]
    report.writerow([measured[k] for k in 'kind block bytes forms checksum reads peak held following allocations'.split()]
                    + ['/'.join(str(x['collections']) for x in series), f'{median(ts):.3f}', f'{min(ts):.3f}-{max(ts):.3f}'])
