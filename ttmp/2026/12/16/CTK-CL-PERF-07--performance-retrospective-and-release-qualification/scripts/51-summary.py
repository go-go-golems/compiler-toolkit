"""Audit the complete uu service JSONL. Emit one TSV row per worker and command.

Usage: python3 -B 51-summary.py clperf07-service.jsonl > 50-workers.tsv
       python3 -B 51-summary.py clperf07-service.jsonl --ranges > 50-ranges.tsv
All calculations use recorded observations. No process is launched.
"""
from itertools import permutations
import json
from pathlib import Path
import runpy
from statistics import median
import sys

driver = runpy.run_path(str(Path(__file__).with_name('50-drive.py')))


def read(path):
    build, *rows = [json.loads(line) for line in path.read_text().splitlines()]
    driver['events']['verify_row'](build)
    assert build['engine'] == 'build' and build['trial'] == 'check'
    assert [(r['rotation'], r['position'], r['engine']) for r in rows] == list(driver['schedule']('measure', 'all'))
    # Confirm the balancing properties independently of the schedule generator.
    engines = driver['engines']
    orders = [[r['engine'] for r in rows if r['rotation'] == i] for i in range(4)]
    assert all(set(column) == set(engines) for column in zip(*orders))
    pairs = [pair for order in orders for pair in zip(order, order[1:])]
    assert sorted(pairs) == sorted(permutations(engines, 2))
    for row in rows:
        driver['verify'](row)
        assert row['trial'] == 'measure'
        assert all(row[k] == build[k] for k in ('label', 'commit', 'source', 'inputs'))
        if row['engine'] != 'sbcl':
            assert row['image'] == build['image'] and row['ready']['version'] == build['version']
    return rows


def worker(row, block):
    before, after = block['before'], block['after']
    ns = block['latency_ns']
    n = len(ns)
    order = sorted(range(n), key=ns.__getitem__)
    marks = set(after['marks'])
    marked = [ns[i] for i in order if i in marks]
    unmarked = [ns[i] for i in order if i not in marks]

    def percentile(p):
        return ns[order[(n*p+99)//100-1]] / 1000

    def delta(key):
        return after['heap'][key] - before['heap'][key]

    def native(key):
        return after['native'][key] - before['native'][key]

    def cpu(sample):
        if 'cpu' in sample:
            return sum(sample['cpu'].values())
        return sample['cpu_us']

    reference = row['engine'] == 'sbcl'
    return dict(
        rotation=row['rotation'], position=row['position'], engine=row['engine'], command=block['command'],
        n=n, median_us=median(ns)/1000, p95_us=percentile(95), p99_us=percentile(99), max_us=max(ns)/1000,
        req_s=n*1e9/block['elapsed_ns'], peak_mib=row['lifetime']['peak_rss_kib']/1024,
        first_half_median_us=median(ns[:n//2])/1000, last_half_median_us=median(ns[n//2:])/1000,
        block_cpu_us=cpu(after)-cpu(before), collections=delta('collections'), marked=len(marked),
        marked_in_slowest_ten=len(marks.intersection(order[-10:])), p99_marked=int(order[(n*99+99)//100-1] in marks),
        marked_pct_time=100*sum(marked)/sum(ns),
        marked_median_us=median(marked)/1000 if marked else None,
        unmarked_median_us=median(unmarked)/1000 if unmarked else None,
        unmarked_max_us=max(unmarked)/1000 if unmarked else None,
        allocations_per_request=delta('allocations')/n if not reference else None,
        bytes_consed_per_request=delta('bytes_consed')/n if reference else None,
        sbcl_gc_cpu_us=after['gc_cpu_us']-before['gc_cpu_us'] if reference else None,
        sbcl_stack_bytes=after.get('stack_bytes'), max_depth=after.get('maximumDepth'),
        instructions_per_request=(after['instructions']-before['instructions'])/n if not reference else None,
        calls_per_request=(after['calls']-before['calls'])/n if not reference else None,
        invokes_per_request=native('invocations')/n if not reference else None,
        words_in_per_request=native('wordsIn')/n if not reference else None,
        words_out_per_request=native('wordsOut')/n if not reference else None,
        links=after['native']['linked'] if not reference else None,
        code_bytes=after['native']['liveBytes'] if not reference else None,
        words_before=before['heap'].get('usedWords'), words_after=after['heap'].get('usedWords'),
        capacity_before=before['heap'].get('capacityWords'), capacity_after=after['heap'].get('capacityWords'),
        moved_words=delta('movedWords') if not reference else None,
        reclaimed_words=delta('reclaimedWords') if not reference else None,
        dynamic_bytes_before=before['heap'].get('dynamic_bytes'), dynamic_bytes_after=after['heap'].get('dynamic_bytes'))


def display(x):
    if x is None:
        return '-'
    return f'{x:.4f}' if isinstance(x, float) else str(x)


def ranges(records):
    for engine in driver['engines']:
        for command in ['REPORT', 'PING']:
            group = [r for r in records if (r['engine'], r['command']) == (engine, command)]
            for key in group[0]:
                if key in ('rotation','position','engine','command','n'):
                    continue
                values = [r[key] for r in group if r[key] is not None]
                if values:
                    yield dict(engine=engine, command=command, metric=key, workers=len(values),
                               median=median(values), low=min(values), high=max(values))


if __name__ == '__main__':
    records = [worker(row, b) for row in read(Path(sys.argv[1])) for b in row['blocks']]
    if sys.argv[2:] == ['--ranges']:
        records = list(ranges(records))
    print(*records[0], sep='\t')
    for record in records:
        print(*map(display, record.values()), sep='\t')
