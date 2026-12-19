"""Index the three frozen PERF-01 timing envelopes. No compiler or clocks.

    python3 04-index.py                   # all three studies
    python3 04-index.py scalar events     # selected evidence only

Every phase has a worker id, a one-based source line and an ordinal. The
application writes one JSON object with nested phases per worker. The two
other harnesses stream one phase per line. A dash means unavailable.
"""
from contextlib import redirect_stdout
import csv
from hashlib import sha256
import io
import json
from pathlib import Path
import re
import runpy
import sys

scripts = Path(__file__).resolve().parent
sources = scripts.parent / 'sources'
day = scripts.parents[1]
auditors = {
    'scalar': day / 'CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/04-summary.py',
    'events': scripts / '03-events.py',
    'system': day / 'CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/scripts/05-summary.py',
}


def check(study, path):
    # Reuse the exact workload contracts, including the original path
    # expectations, requests, calibration, compiled components and answers.
    previous = sys.argv
    try:
        sys.argv = [str(auditors[study]), str(path)]
        with redirect_stdout(io.StringIO()):
            audit = runpy.run_path(sys.argv[0])
            if study == 'events':
                rows = [json.loads(line) for line in path.read_text().splitlines()]
                audit['verify'](rows)
                assert all(row['trial'] == 'measure' for row in rows)
                return rows
            return audit['rows']
    finally:
        sys.argv = previous


def receipts(study, path, rows):
    (label, commit), = {(r['label'], r['commit']) for r in rows if 'engine' in r}
    assert label == path.stem
    log = (sources / (label + ('.log' if study == 'events' else '-2.log'))).read_text()
    state = path.with_suffix('.state.txt').read_text()
    (request, tree), = re.findall(r'^PASS +timing timing/' + re.escape(label)
                                  + r' \((r\d+)\) on tree ([0-9a-f]+) ', log, re.M)
    assert f'on tree {tree} (HEAD {commit})' in log and 'bench/timed @x64' in log and 'uu ' in log
    assert 'exit 0' in state
    cpu, = re.findall(r'^before: .*; cpu (\d+) at ', state, re.M)
    image, = {r['digest'] for r in rows if r.get('phase') == 'image'} or {rows[0].get('image')}
    return [request, label, tree, commit, 'uu', 'x64', cpu, sha256(path.read_bytes()).hexdigest(),
            rows[0].get('source'), image, len(rows)]


def collect(study, workers, phases):
    path = sources / ('clperf01-' + study + '.jsonl')
    rows = check(study, path)
    receipt = receipts(study, path, rows)
    groups = {}
    for line, row in enumerate(rows, 1):
        if row.get('phase') == 'image':
            continue
        role = row.get('role', 'produce' if row['engine'] == 'build' else 'restore')
        order = row['order'] if study == 'scalar' else row['rotation']
        key = row.get('mode', 'time'), role, row['engine'], order
        group = groups.setdefault(key, [])
        for p in row['phases'] if study == 'events' else [row]:
            group.append((line, p))
    positions = {}
    for i, ((mode, role, engine, order), group) in enumerate(groups.items()):
        worker = receipt[0] + '-' + str(i)
        row = rows[group[0][0]-1]
        finish = group[-1][1]
        if study == 'scalar':
            key = mode, role, order
            position = positions.get(key, 0)
            positions[key] = position + 1
        else:
            position = row['position'] if study == 'events' else row['order']
        peak = finish.get({'scalar':'rss_kib', 'events':'peakKiB', 'system':'peak_rss_kib'}[study])
        assert peak > 0
        workers.append([worker, receipt[0], mode, role, engine, row['version'], order, position, len(group),
                        peak, finish.get('minor_faults'), finish.get('major_faults'),
                        row.get('first_us'), row.get('wall_us') if study == 'events' else None])
        batch = next((p['calls'] for _, p in group if p['phase'] == 'batch'), None)
        before = {}
        for j, (line, p) in enumerate(group):
            phase = p['phase']
            count, name = p.get('count'), p.get('name')
            inputs = p.get('n') if name else None
            if study == 'system' and phase == 'steady':
                count = batch
            if study == 'events':
                # These snapshots are cumulative over the life of a session.
                def delta(k):
                    return p['target'][k] - before.get(k, 0)
                links, calls, regions, inp, out = map(delta, ['linked','invocations','regions','wordsIn','wordsOut'])
                before = p['target']
                used = p['heap']['usedWords']
            elif study == 'scalar':
                c = p.get('counters', {})
                links, calls, regions, inp, out = map(c.get, ['linked','invocations','regions','wordsIn','wordsOut'])
                used = None
            else:
                links = p['linked'] - p['linked_before'] if 'linked' in p else None
                calls = p.get('native_invocations')
                regions = inp = out = None
                used = p.get('used_words')
            phases.append([worker, j, line, phase, name, inputs, count, p.get('checksum', p.get('result')),
                           p.get('wall_us'), p.get('cpu_us'), links, calls, regions, inp, out, used, p.get('rss')])
    return [*receipt, len(groups)]


def main(studies):
    workers, phases = [], []
    requests = [collect(study, workers, phases) for study in studies]
    assert len({r[0] for r in requests}) == len(requests)
    # Do not overwrite the full index when inspecting a subset.
    prefix = '04-' if list(studies) == list(auditors) else '04-' + '-'.join(studies) + '-'
    for table, columns, body in [
        ('requests', 'request label snapshot commit host arch cpu jsonl_sha256 source_sha256 shared_image_sha256 lines workers', requests),
        ('workers', 'worker request mode role engine version order position phases peak_kib minor_faults major_faults through_first_us process_wall_us', workers),
        ('phases', 'worker ordinal line phase case size count answer wall_us cpu_us links invokes regions words_in words_out used_words rss_bytes', phases),
    ]:
        with (sources / (prefix + table + '.tsv')).open('w', newline='') as out:
            w = csv.writer(out, delimiter='\t', lineterminator='\n')
            w.writerow(columns.split())
            for row in body:
                w.writerow(['-' if cell is None else cell for cell in row])
        print(table, len(body))


if __name__ == '__main__':
    main(sys.argv[1:] or auditors)
