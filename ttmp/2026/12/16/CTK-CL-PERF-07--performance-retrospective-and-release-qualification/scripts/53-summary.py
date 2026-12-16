"""Audit the charged preparation comparison. Emit workers, --ranges or --events."""
import json
from pathlib import Path
import runpy
import sys

here = Path(__file__).resolve().parent
driver = runpy.run_path(str(here/'53-drive.py'))
summary = runpy.run_path(str(here/'52-summary.py'))


def worker(row, block):
    result = summary['worker'](row, block)
    boundary = row['blocks'][0]['before']
    preparation = boundary['preparation']
    prior, next_heap = preparation['before'], boundary['heap']
    counter = next_heap['collections'] - prior['collections']
    intervals = block['after']['intervals']
    first = intervals[0] if intervals else None
    # Preparation clock stops before the initial snapshot. The caller starts
    # the REPORT clock after that snapshot or after the separate PING block.
    return dict(result,
        intervention_count=counter, intervention_ms=preparation['charge_ns']/1e6,
        intervention_moved=next_heap['movedWords']-prior['movedWords'],
        intervention_reclaimed=next_heap['reclaimedWords']-prior['reclaimedWords'],
        intervention_compact_ms=boundary['intervals'][-1]['duration_ns']/1e6 if counter else 0,
        preparation_ms=preparation['elapsed_ns']/1e6,
        service_ms=block['elapsed_ns']/1e6,
        charged_ms=(preparation['elapsed_ns']+block['elapsed_ns'])/1e6,
        intervention_plus_service_collections=counter+len(intervals),
        first_compact_ms=first['duration_ns']/1e6 if first else None,
        first_moved=first['after']['movedWords']-first['before']['movedWords'] if first else None,
        first_reclaimed=first['after']['reclaimedWords']-first['before']['reclaimedWords'] if first else None)


if __name__ == '__main__':
    rows = [json.loads(line) for line in Path(sys.argv[1]).read_text().splitlines()]
    driver['heap']['verify'](rows, driver['arms'])
    driver['verify_preparation'](rows)
    assert rows[1]['trial'] == 'measure'
    # The extra charge metrics apply to REPORT only. PING remains recorded
    # in the full archive and present in this view as the paired control.
    records = []
    for row in rows[1:]:
        report, = [b for b in row['blocks'] if b['command'] == 'REPORT']
        ping, = [b for b in row['blocks'] if b['command'] == 'PING']
        if sys.argv[2:] == ['--events']:
            records.extend(summary['events'](row, report))
        else:
            item = worker(row, report)
            item['ping_median_us'] = summary['worker'](row,ping)['median_us']
            records.append(item)
    if sys.argv[2:] == ['--ranges']:
        records = list(summary['ranges'](records, driver['arms']))
    print(*records[0], sep='\t')
    for record in records:
        print(*map(summary['base']['display'], record.values()), sep='\t')
