"""Replay 52-drive JSONL. Choose worker rows (default), --events, or --ranges."""
import json
from pathlib import Path
import runpy
from statistics import median
import sys

here = Path(__file__).resolve().parent
driver = runpy.run_path(str(here/'52-drive.py'))
base = runpy.run_path(str(here/'51-summary.py'))


def worker(row, block):
    summary = base['worker'](row, block)
    before, after = block['before'], block['after']
    phase, setup, live = row['ready']['phase'], row['ready']['setup'], row['closed']['live']
    intervals = after['intervals']
    pauses = [c['duration_ns'] for c in intervals]
    latency = block['latency_ns']
    summary.pop('engine')
    # Baseline fields that are constant or absent because these workers are all VM.
    for key in ['sbcl_gc_cpu_us','sbcl_stack_bytes','bytes_consed_per_request','dynamic_bytes_before',
                'dynamic_bytes_after','invokes_per_request','words_in_per_request','words_out_per_request',
                'links','code_bytes']:
        summary.pop(key)
    return dict(variant=row['variant'], **summary,
        worst_index=latency.index(max(latency)), first_gc_index=intervals[0]['index'] if pauses else None,
        worst_gc_index=intervals[pauses.index(max(pauses))]['index'] if pauses else None,
        compact_total_ms=sum(pauses)/1e6, compact_share_pct=100*sum(pauses)/sum(latency),
        compact_median_ms=median(pauses)/1e6 if pauses else None, compact_max_ms=max(pauses)/1e6 if pauses else None,
        scans=after['scans']-before['scans'], allocated_words=driver['allocated'](block),
        free_words_before=before['heap']['capacityWords']-before['heap']['usedWords'],
        free_words_after=after['heap']['capacityWords']-after['heap']['usedWords'],
        rss_before_mib=before['memory']['rss']/2**20, rss_after_mib=after['memory']['rss']/2**20,
        buffers_after_mib=after['memory']['arrayBuffers']/2**20, host_used_after_mib=after['memory']['heapUsed']/2**20,
        service_peak_mib=after['peakKiB']/1024, live_words=live['usedWords'], live_objects=live['objects'],
        setup_collections=setup['heap']['collections'],
        setup_compact_ms=sum(c['duration_ns'] for c in setup['intervals'])/1e6,
        scanner_ms=phase.get('scanner_ns',0)/1e6, heap_ms=phase['heap_ns']/1e6,
        restore_ms=phase['restore_ns']/1e6, first_ms=phase['first_ns']/1e6, setup_ms=sum(phase.values())/1e6)


def events(row, block):
    for event in block['after']['intervals']:
        i = event['index']
        before, after = event['before'], event['after']
        ns = block['latency_ns'][i]
        yield dict(variant=row['variant'], rotation=row['rotation'], position=row['position'],
                   command=block['command'], index=i, request_ms=ns/1e6, compact_ms=event['duration_ns']/1e6,
                   compact_share_pct=100*event['duration_ns']/ns, capacity=before['capacityWords'],
                   used_before=before['usedWords'], used_after=after['usedWords'],
                   moved_words=after['movedWords']-before['movedWords'],
                   reclaimed_words=after['reclaimedWords']-before['reclaimedWords'])


def ranges(records, arms=driver['variants']):
    for name in arms.values():
        for command in ('REPORT','PING'):
            group = [r for r in records if (r['variant'],r['command']) == (name,command)]
            if not group:
                continue
            for key in group[0]:
                if key in ('variant','command','rotation','position','n'):
                    continue
                values = [r[key] for r in group if r[key] is not None]
                if values:
                    yield dict(variant=name, command=command, metric=key, workers=len(values),
                               median=median(values), low=min(values), high=max(values))


if __name__ == '__main__':
    rows = [json.loads(line) for line in Path(sys.argv[1]).read_text().splitlines()]
    driver['verify'](rows)
    assert rows[1]['trial'] == 'measure'
    pairs = [(r,b) for r in rows[1:] for b in r['blocks']]
    if sys.argv[2:] == ['--events']:
        records = [event for r,b in pairs for event in events(r,b)]
    else:
        records = [worker(r,b) for r,b in pairs]
        if sys.argv[2:] == ['--ranges']:
            records = list(ranges(records))
    print(*records[0], sep='\t')
    for record in records:
        print(*map(base['display'],record.values()), sep='\t')
