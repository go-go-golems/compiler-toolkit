"""Read complete PERF-03 rotations only. No clocks or executable inputs."""
import json
from pathlib import Path
import runpy
from statistics import median
import sys

scripts = Path(__file__).resolve().parent
driver = runpy.run_path(str(scripts/'04-drive.py'))
check, policies = (driver[k] for k in ('check', 'policies'))
source = driver['checksum'](driver['fixture'])
rows = [json.loads(line) for line in Path(sys.argv[1]).read_text().splitlines()]
identity, = {(r['version'], r['arch'], r['revision'], r['label'], r['source']) for r in rows}
assert identity[-1] == source
wanted = []
for i in range(len(policies)):
    wanted.append(('time', i, -1, 'build'))
    wanted.extend(('time', i, n, choice) for n, choice in enumerate(policies[i:]+policies[:i]))
wanted.extend(('profile', -1, n, choice) for n, choice in [(-1,'build'), (0,'separate'),
            (1,'group'), (2,'lean'), (len(policies),'replay')])
assert wanted == [(r['mode'],r['order'],r['position'],r['choice']) for r in rows]
images = {}
for r in rows:
    check(r)
    assert images.setdefault(r['order'],r['image']) == r['image']
    if r['choice'] != 'build':
        assert r['repeats'] == 32
print(*identity,len(rows),'workers')
print('Matched images by order', images)


def stats(values):
    return f'{median(values):.6g} [{min(values):.6g}, {max(values):.6g}]'


def metrics(r):
    phases = r['phases']
    if r['choice'] == 'build':
        return {**{k+'_ms': v['ms'] for k,v in phases.items()},
                'portable_bytes':r['portable'], 'image_bytes':r['imageBytes'],
                'peak_MiB':r['peakKiB']/1024}
    t = {k:v['ms'] for k,v in phases.items()}
    s = r['samples']
    out = {'process_ms':r['processMs'], 'peak_MiB': r['peakKiB']/1024,
           'restore_cpu_ms':phases['restore']['cpuMs'],
           'through_first_ms': t['restore'] + t['first'],
           'through_all_ms':t['restore'] + t['first'] + t['others'],
           'batch_us_per_call':t['batch'] * 1000 / (r['repeats'] * 2),
           'batch_invocations_per_call':(s['repeated']['invocations'] - s['called']['invocations'])/(r['repeats']*2)}
    for name, elapsed in t.items():
        out[name+'_ms'] = elapsed
    for index in ['ready','first','called','held','partial','replaced','closed']:
        for metric in ('linked','released','liveBytes','rss','used'):
            out[index+'_'+metric] = s[index][metric]
    return out


observations = {(r['order'],r['choice']): metrics(r) for r in rows if r['mode'] == 'time'}
orders = range(len(policies))
for variants in [['build'], policies]:
    print('metric', *variants, sep='\t')
    for name in observations[0,variants[0]]:
        print(name, *(stats([observations[i,x][name] for i in orders]) for x in variants), sep='\t')
print('pair','metric','order differences','median [low, high]',sep='\t')
for a,b in [('group','separate'), ('lean','group'), ('entry','group'), ('group','vm')]:
    for name in ('restore_ms','through_first_ms','through_all_ms','batch_us_per_call','process_ms',
                 'partial_liveBytes','peak_MiB'):
        d = [observations[i,a][name] - observations[i,b][name] for i in orders]
        print(a+' minus '+b, name, ','.join(f'{x:.6g}' for x in d), stats(d), sep='\t')

print('profile','phase','pass','runs','changed','self_ms',sep='\t')
for r in rows:
    if r['mode'] != 'profile':
        continue
    if r['choice'] == 'replay':
        print('replay',r['replay'])
        continue
    for phase, data in r['phases'].items():
        for step in sorted(data['stages'],key=lambda s:s['self'], reverse=True):
            print(r['choice'],phase,step['name'],step['runs'],step['changed'],round(step['self'],4),sep='\t')
