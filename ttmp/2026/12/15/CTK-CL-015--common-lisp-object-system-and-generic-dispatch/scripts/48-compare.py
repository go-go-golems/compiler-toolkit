"""Report build and program observations independently, preserving paired rounds."""
from pathlib import Path
from statistics import geometric_mean, median
import csv
import hashlib
import json
import sys

root = Path(__file__).resolve().parents[1]
prefix = root / 'sources' / sys.argv[1]
data = [json.loads(line) for line in prefix.with_suffix('.jsonl').read_text().splitlines()]
assert len({d['commit'] for d in data}) == 1
assert len({d['source'] for d in data}) == 1
assert data[0]['source'] == hashlib.sha256((root / 'scripts/47-input.lisp').read_bytes()).hexdigest()
engines = ['sbcl', 'ctk']
ids = sorted({r['round'] for r in data})
assert len(ids) == (1 if sys.argv[1].endswith('-pilot') else 4)
names = list(dict.fromkeys(d['name'] for d in data if d['phase'] == 'steady'))
assert len(names) == 13
rows = {(d['engine'], d['round'], d['role'], d['phase'], d.get('name')): d for d in data}
assert len(rows) == len(data)


def phase(engine, role, event, name=None):
    return [rows[engine, r, role, event, name] for r in ids]


def ms(group):
    return median(r['wall_us'] for r in group) / 1000


def column(group, field):
    return median(r[field] for r in group)


def emit(writer, values):
    writer.writerow([f'{value:.4f}' if isinstance(value, float) else value for value in values])


with open(str(prefix) + '-phases.csv', 'w') as f:
    writer = csv.writer(f, lineterminator='\n')
    writer.writerow('engine role rounds ready_ms action action_ms min_ms max_ms action_cpu_ms action_alloc_kib gc_count gc_cpu_ms after_gc_kib rss_peak_mib artifact_bytes bytecodes prepack_cpu_ms first_call_ms ping_ms page_faults_major page_faults_minor voluntary_switches preemptions'.split())
    for role, action, status in [('compiler', 'compile', 'built'), ('program', 'load', 'loaded')]:
        for engine in engines:
            ready = phase(engine, role, 'startup')
            act = phase(engine, role, action)
            used = phase(engine, role, status)
            process = phase(engine, role, 'process')
            first = phase(engine, role, 'first', 'uniform') if role == 'program' else []
            ping = phase(engine, role, 'ping') if role == 'program' else []
            emit(writer, [
                engine, role, len(ids), ms(ready), action, ms(act),
                min(r['wall_us'] for r in act)/1000, max(r['wall_us'] for r in act)/1000,
                column(act, 'cpu_us')/1000, column(act, 'allocated_bytes')/1024, column(act, 'gc_count'),
                column(act, 'gc_cpu_us')/1000, column(used, 'used_bytes')/1024, column(process, 'rss_kib')/1024,
                column(used, 'artifact_bytes') if role == 'compiler' else '',
                column(act, 'bytecodes') if role == 'compiler' and engine == 'ctk' else '',
                column(act, 'compile_cpu_us')/1000 if role == 'compiler' and engine == 'ctk' else '',
                ms(first) if first else '', ms(ping) if ping else '',
                *[column(process, key) for key in ['major_faults', 'minor_faults', 'voluntary_switches', 'involuntary_switches']]
            ])


def per_item(record, key):
    return record[key] / (record['count'] * record['n'])


ratios = []
with open(str(prefix) + '-execution.csv', 'w') as f:
    writer = csv.writer(f, lineterminator='\n')
    fields = ['ns_per_item', 'min_ns', 'max_ns', 'cpu_ns', 'items_per_s', 'alloc_b', 'gc_cpu_pct', 'gc_per_million', 'min_sample_ms']
    writer.writerow(['case', 'rounds', 'items_per_batch', 'checksum', 'ctk_over_sbcl'] +
                    [e + '_' + x for e in engines for x in fields] + ['ctk_vm_instructions', 'ctk_lookup_hits', 'ctk_lookup_misses'])
    for name in names:
        sides = [phase(e, 'program', 'steady', name) for e in engines]
        assert len({(r['n'], r['checksum'] / r['count']) for side in sides for r in side}) == 1
        ratio = median(per_item(c,'wall_us') / per_item(s,'wall_us') for s,c in zip(*sides))
        ratios.append(ratio)
        first = sides[0][0]
        values = [name, len(ids), first['n'], first['checksum']//first['count'], ratio]
        for group in sides:
            ns = [1000 * per_item(r, 'wall_us') for r in group]
            values.extend([median(ns), min(ns), max(ns),
                        median(1000 * per_item(r, 'cpu_us') for r in group), 1e9 / median(ns),
                        median(per_item(r, 'allocated_bytes') for r in group),
                        median(100*r['gc_cpu_us']/r['cpu_us'] for r in group),
                        median(1e6*per_item(r,'gc_count') for r in group), min(r['wall_us'] for r in group)/1000])
        values.extend(median(per_item(r,key) for r in sides[1]) for key in ['instructions','hits','misses'])
        emit(writer, values)
print('steady CTK/SBCL wall ratios over', len(ratios), 'cases in', len(ids), 'rounds',
      'min %.2f, geometric mean %.2f, median %.2f, max %.2f' %
      (min(ratios), geometric_mean(ratios), median(ratios), max(ratios)))

if any(row['role'] == 'repeat' for row in data):
    with open(str(prefix) + '-repeat.csv', 'w') as f:
        writer = csv.writer(f, lineterminator='\n')
        writer.writerow('engine rounds rebuild_ms reload_ms rebuild_cpu_ms reload_cpu_ms reload_checksum'.split())
        for engine in engines:
            build = phase(engine, 'repeat', 'rebuild')
            load = phase(engine, 'repeat', 'reload')
            answer = column(phase(engine, 'repeat', 'reloaded'), 'checksum')
            emit(writer, [engine, len(ids), ms(build), ms(load), column(build, 'cpu_us')/1000,
                          column(load, 'cpu_us')/1000, answer])
