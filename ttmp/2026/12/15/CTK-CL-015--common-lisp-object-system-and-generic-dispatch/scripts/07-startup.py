"""Startup and first call. Counts come from separate observations with a collection before the call."""
import csv, json, sys
from pathlib import Path
from statistics import median

src = Path(__file__).resolve().parent.parent / 'sources'
rows = [json.loads(line) for line in (src / (sys.argv[1] + '.jsonl')).read_text().splitlines()]
assert len({r['commit'] for r in rows}) == 1
assert len({tuple(r['packet']) for r in rows if r['kind'] != 'kernel'}) == 1
report = csv.writer(sys.stdout, lineterminator='\n')
report.writerow('kind samples startup_ms first_ms inclusive_ms startup_range_ms peak_arena_words inspection_allocations collections retained_words timed_allocations_min timed_allocations_max'.split())

def stats(name, records, counter):
    startup = [r['startMs'] for r in records]
    first = [r['callMs'] for r in records]
    report.writerow([name, len(records), '%.3f'%median(startup), '%.3f'%median(first),
        '%.3f'%median(x+y for x,y in zip(startup,first)), '%.3f-%.3f'%(min(startup),max(startup)),
        counter['capacity'], counter['allocations'], counter['collections'], counter.get('retained','-'),
        min(r['allocations'] for r in records), max(r['allocations'] for r in records)])

for cold in (r for r in rows if r['phase'] == 'cold'):
    stats('first session', [cold], cold)
for measured in (r for r in rows if r['phase'] == 'inspection'):
    if measured['stress']:
        stats('session stress', [measured], measured)
    else:
        values = [r for r in rows if r['phase'] == 'timing' and r['kind'] == measured['kind']]
        assert [r['round'] for r in values] == [0, 1, 2, 3]
        # A fresh random seed may require an arena integer. Report observed counts for each phase independently.
        stats(measured['kind'], values, measured)
