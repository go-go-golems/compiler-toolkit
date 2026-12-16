"""Offline reduction only. Require paired complete rotations and profile evidence."""
import json
from math import ceil
from pathlib import Path
import runpy
from statistics import median
import sys

driver = runpy.run_path(str(Path(__file__).with_name('02-run.py')))
policies = driver['policies']
runs = []
for filename in sys.argv[1:]:
    rows = [json.loads(line) for line in Path(filename).read_text().splitlines()]
    label, = {r['label'] for r in rows}
    for r in rows:
        driver['check'](r)
    runs.extend(rows)
identity, = {(r['arch'], r['version'], r['revision']) for r in runs}
labels = sorted({r['label'] for r in runs})
assert len(labels) == len(sys.argv)-1 and len(labels) > 0
print('toolchain',identity,labels)


def stats(values):
    return f'{median(values):.4f} [{min(values):.4f}, {max(values):.4f}]'


def metrics(row):
    phases = row['phases']
    return {
        'restore_ms': phases['restore']['ms'],
        'restore_cpu_ms': phases['restore']['cpuMs'],
        'launch_to_answer_ms': row['launchMs'],
        'second_ms': phases['second']['ms'],
        'process_ms': row['processMs'],
        'peak_MiB': row['peakKiB']/1024,
        'disk': row['disk'],
        'image': row['imageBytes'],
        'live': row['native']['liveBytes'],
    }


for work in ['scalar','asdf']:
    cases = [r for r in runs if r['work'] == work]
    print('workload',work)
    trials = []
    for label in labels:
        subset = [r for r in cases if r['label'] == label]
        base, = {r['image'] for r in subset if r['generation'] == 'base'}
        print(label,base)
        for order in range(len(policies)):
            selected = sorted([r for r in subset if r['order'] == order], key=lambda r:r['position'])
            assert [r['choice'] for r in selected] == policies[order:] + policies[:order]
            assert [r['position'] for r in selected] == list(range(len(policies)))
            assert all(r['mode'] == 'time' and r['image'] == base for r in selected)
            trials.append({r['choice']:metrics(r) for r in selected})
    print('metric', *policies, sep='\t')
    for name in trials[0]['vm']:
        print(name, *(stats([t[p][name] for t in trials]) for p in policies), sep='\t')
    print('pair','metric','median [low, high]','differences',sep='\t')
    for a,b in [('warm','plain'), ('empty','plain'), ('warm','vm')]:
        for name in ('restore_ms','launch_to_answer_ms','peak_MiB','process_ms'):
            d = [t[a][name] - t[b][name] for t in trials]
            print(a+' minus '+b, name, stats(d), ','.join(f'{x:.4f}' for x in d),sep='\t')
    for metric in ['restore_ms','launch_to_answer_ms']:
        costs = [t['empty'][metric]-t['plain'][metric] for t in trials]
        gains = [t['plain'][metric]-t['warm'][metric] for t in trials]
        required = 1+ceil(max(0, median(costs))/median(gains)) if median(gains)>0 else None
        print('launches including publisher',metric,required)
    publishers = [r['processMs'] for r in cases if r['order'] == -1 and r['choice'] == 'empty']
    assert len(publishers) == len(labels)
    benefit = median(t['plain']['launch_to_answer_ms'] - t['warm']['launch_to_answer_ms'] for t in trials)
    repay = ceil(median(publishers)/benefit) if benefit > 0 else None
    print('offline publisher ms', stats(publishers), 'launches to repay offline publisher', repay)
    for r in cases:
        if r['choice'] == 'build' and work == 'asdf':
            print('plan', r['label'], r['plan'], r['phases'])
        if r['generation'] != 'base':
            print('edit',r['generation'],r['order'],r['disk'],round(r['launchMs'],4),r['groups'])
        if r['mode'] == 'profile':
            print('profile', r['label'],r['choice'],'stage','runs','self_ms',sep='\t')
            for item in r['phases']['restore']['stages']:
                print('profile', r['label'],r['choice'],item['name'],item['runs'],round(item['self'],4),sep='\t')
