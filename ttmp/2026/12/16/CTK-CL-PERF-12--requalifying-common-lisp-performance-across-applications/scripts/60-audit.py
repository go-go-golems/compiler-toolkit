"""Audit saved direct Mid sweeps, all first answers, transfer counts and Gate identities."""
from itertools import permutations
import json
from pathlib import Path
import runpy
from statistics import median
import sys

here = Path(__file__).resolve().parent
driver = runpy.run_path(str(here/'60-drive.py'))
arms = (*driver['modes'], 'sbcl')
additional = driver['identity']['count'] - 1


def workload():
    """Count logical operations in the emitter from closure identities, without running a queue."""
    n, edges = driver['oracle']['graphs']['modules']
    rows = driver['expected']['modules']['rows']
    into = [len(r['affected']) for r in rows]
    out = [sum(i in r['affected'] for r in rows) for i in range(n)]
    assert sum(into) == sum(out) == driver['identity']['affected']
    result = []
    for direction, vertex, hits, sizes in [('imports',0,into,out),('consumers',1,out,into)]:
        # Every visited row inspects each outgoing edge exactly once.
        visits = sum(hits[edge[vertex]] for edge in edges)
        enqueued = sum(hits)
        result.append(dict(direction=direction, searches=n, queue_max=max(sizes),
            enqueues=enqueued, edge_visits=visits, already_seen=visits-(enqueued-n),
            mask_clears=n*n, row_loads=2*enqueued,
            loads=3*enqueued+2*visits, stores=n*n+2*enqueued))
    return result


def workers(path):
    rows = [json.loads(line) for line in path.read_text().splitlines()]
    expected = [(i, j, arm) for i, order in enumerate(permutations(arms)) for j, arm in enumerate(order)]
    assert [(r['rotation'], r['position'], r['engine']) for r in rows] == expected
    assert len({(r['commit'], r['repeat']) for r in rows}) == 1
    build_record, node_versions, widths = None, set(), set()
    for row in rows:
        assert row['label'] == path.stem and row['trial'] == 'measure'
        driver['verify'](row)
        ready, build = row['ready'], row['build']
        if row['engine'] == 'sbcl':
            if build_record is None:
                build_record = build
            assert build_record == build
        else:
            assert build is None and ready['arch'] == 'x64'
            node_versions.add(ready['version'])
            widths.add(ready['words'])
    assert len(node_versions) == len(widths) == 1
    return [describe(row) for row in rows]


def describe(row):
    active, = (b for b in row['blocks'] if b['op'] == 'SWEEP')
    ping, = (b for b in row['blocks'] if b['op'] == 'PING')
    def cpu(snapshot):
        return sum(snapshot['cpu'].values()) if 'cpu' in snapshot else snapshot['cpu_us']
    n, ready, use = row['repeat'], row['ready'], row['usage']
    phases = ready.get('setup_ns', {})
    setup = sum(phases.values()) if phases else None
    count = None
    if 'native' in row['first']:
        count = (active['after']['native']['invocations'] - active['before']['native']['invocations']) // n
    build = row['build']
    # Compare the first request after priming with the rest of that block.
    # Per-response latency excludes the digest and other work between exchanges.
    timings = {}
    for block in (active, ping):
        ns = block['latency_ns']
        name = block['op'].lower()
        timings[name+'_initial_us'] = ns[0]/1000
        timings[name+'_rest_median_us'] = median(ns[1:])/1000 if len(ns) > 1 else None
    return dict(order=row['rotation'], position=row['position'], engine=row['engine'], version=ready['version'],
        repeats=n, invocations=count, sweep_us=active['elapsed_ns']/1000/n,
        ping_us=ping['elapsed_ns']/1000/n, cpu_us=(cpu(active['after'])-cpu(active['before']))/n,
        ping_cpu_us=(cpu(ping['after'])-cpu(ping['before']))/n,
        ready_ms=row['ready_ns']/1e6, first_ms=row['first_ns']/1e6,
        first_exchange_us=(row['first_ns']-row['ready_ns'])/1000,
        process_ms=use['lifetime_ns']/1e6, process_cpu_ms=use['cpu_us']/1000, peak_mib=use['peak_kib']/1024,
        producer_ms=build['usage']['lifetime_ns']/1e6 if build else None,
        producer_cpu_ms=build['usage']['cpu_us']/1000 if build else None,
        compile_file_ms=build['compile_us']/1000 if build else None,
        fasl_bytes=build['size'] if build else None,
        linked_bytes=ready.get('code_bytes'), frame_words=ready.get('words'),
        setup_ms=setup/1e6 if setup else None, other_ready_ms=(row['ready_ns']-setup)/1e6 if setup else None,
        **{k+'_us': phases[k]/1000 if k in phases else None for k in
           ('read','hash','parse','convert','lower','optimize','link')}, **timings)


def print_rows(rows):
    print(*rows[0], sep='\t')
    for row in rows:
        assert list(row) == list(rows[0])
        print(*('NA' if v is None else v for v in row.values()), sep='\t')


def medians(rows):
    """Take medians of whole-worker observations. Every arm occurs in every order."""
    summaries = []
    for arm in arms:
        group = [row for row in rows if row['engine'] == arm]
        metrics = {}
        for field in rows[0]:
            if field in ('order','position','engine','version'):
                continue
            values = [r[field] for r in group]
            metrics[field] = median(values) if any(x is not None for x in values) else None
        summaries.append(dict(engine=arm, workers=len(group), **metrics))
    return summaries


def contrasts(rows):
    grouped = {(r['order'],r['engine']):r for r in rows}
    orders = sorted({r['order'] for r in rows})
    result = []
    for arm, base in [('query','whole'),('whole','sbcl'),('query','sbcl')]:
        for metric in ['ready_ms','first_ms','sweep_us','ping_us','cpu_us','peak_mib']:
            left = [grouped[i,arm][metric] for i in orders]
            right = [grouped[i,base][metric] for i in orders]
            differences = [x-y for x,y in zip(left,right)]
            result.append(dict(candidate=arm, reference=base, metric=metric, orders=len(orders),
                lower=sum(x<0 for x in differences), equal=differences.count(0),
                candidate_median=median(left), reference_median=median(right),
                delta_min=min(differences), delta_median=median(differences), delta_max=max(differences),
                per_extra_call_ns=median(differences)*1000/additional
                    if (arm,base,metric)==('query','whole','sweep_us') else None,
                deltas=','.join(str(round(x,6)) for x in differences)))
    return result


def receipts(raw):
    # PERF-07 already joins the measured head, job, load state and reader.
    day = here.parents[1]
    audit = day/'CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/13-audit.py'
    receipt = runpy.run_path(str(audit))['receipt']
    program = str(Path(__file__).resolve().relative_to(day))
    print('label request snapshot head config gate host arch cpu seconds records jsonl_sha256 tsv_sha256 reader'.replace(' ', '\t'))
    for path in raw:
        print(*receipt(path, path.with_suffix('.log'), program, [], path.with_suffix('.tsv')), sep='\t')


if __name__ == '__main__':
    args = sys.argv[1:]
    if args[0] == '--workload':
        print_rows(workload())
    elif args[0] == '--receipts':
        receipts(list(map(Path, args[1:])))
    else:
        data = workers(Path(args[-1]))
        if args[0] == '--pairs':
            data = contrasts(data)
        elif args[0] == '--medians':
            data = medians(data)
        print_rows(data)
