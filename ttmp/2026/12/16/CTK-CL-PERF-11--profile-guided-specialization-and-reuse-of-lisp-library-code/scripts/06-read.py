"""Audit the raw PERF-11 JSONL and write one table per question, preserving all pairings."""
import csv
from hashlib import sha256
import json
from pathlib import Path
import runpy
from statistics import median
import sys

here = Path(__file__).resolve().parent
study = runpy.run_path(str(here/'05-study.py'))
common = runpy.run_path(str(study['perf8']/'02-read.py'))
service, policy = study['service'], study['proof']


def audit(records):
    first, rows = records[0], [r for r in records if 'arm' in r]
    decision, = (r for r in records if r.get('kind') == 'decision')
    assert len(records) == len(rows)+2 and first['kind'] == 'calibration'
    study['events']['verify_row'](first['build'])
    study['census']['check_counts'](first['trace'])
    candidates = policy['rank'](first['trace'], first['training']['info'], first['proof']['info'])
    assert candidates == first['policy']
    assert decision == dict(kind='decision', **policy['choose']([r for r in rows if r['study'] != 'deployment']))
    assert [(r['study'], r['rotation'], r['position'], r['arm']) for r in rows] == [
        (name, i, j, arm) for name, arms in study['studies'].items()
        for i, j, arm in study['schedule'](arms, True)]
    plain, publish, hit, revision, sites, lazy = first['products']
    links = plain['closed']['linked']
    assert publish['info']['store']['published'] == hit['info']['store']['hits'] == links
    assert revision['info']['store']['absent'] == links and sites['info']['store']['absent'] > 0
    assert 0 < links < len(lazy['info']['accepted']) == lazy['closed']['linked']

    def verify_worker(row, changed):
        for field in ['image', 'commit', 'label']:
            assert row[field] == first['build'][field]
        names = dict(first['build']['inputs'])
        if changed:
            names['events.txt'] = sha256(study['heldout']).hexdigest()
        assert row['inputs'] == names
        assert row['source'] == sha256(json.dumps(names, sort_keys=True).encode()).hexdigest()
        assert [b['command'] for b in row['blocks']] == list(service['blocks'](row['position']))
        service['verify_blocks'](row, study['answer'] if changed else service['answer'])
        assert row['closed']['linked'] == row['closed']['released'] and row['closed']['liveBytes'] == 0
        assert row['ready']['installed'] == (0 if row is lazy else row['closed']['linked'])
        if 'info' in row and row['arm'] != 'vm':
            assert row['info']['profile'] == first['training']['info']['profile']

    for row in [first['trace'], first['training'], first['proof'], *first['products']]:
        verify_worker(row, row is hit)
    for row in rows:
        verify_worker(row, row['study'] == 'deployment')
        assert row['trial'] == 'measure' and row['launch_to_ready_ns'] > 0
        assert all('profile' not in b[k] for b in row['blocks'] for k in ('before','after'))
        label = decision['choice'] if row['arm'] == 'frozen' else row['arm']
        spec = policy['request'](candidates, label)
        assert sorted(row['info']['accepted']) == sorted(spec['members'])
        if row['arm'] in ('warm', 'empty'):
            assert row['info']['store']['hits' if row['arm'] == 'warm' else 'published'] == links
    return first, rows, decision


def measurements(row):
    # Use the same quantiles and latencies as the independent attribution ticket.
    m = common['metrics'](dict(choice=row['arm'], **row))
    m.pop('choice')
    info = row['info']
    ping, = (b for b in row['blocks'] if b['command'] == 'PING')
    report = common['requests'](row)
    n = report['verified']
    before, after = report['before'], report['after']
    def delta(name):
        return (after['native'][name] - before['native'][name])/n
    launch = row['launch_to_ready_ns']/1e6
    return dict(study=row['study'], arm=row['arm'], **m, launch_ms=launch, launch_block_ms=launch+m['block_ms'],
                prepare_ms=info['prepare_ns']/1e6, restore_ms=info['restore_ns']/1e6,
                ping_us=median(ping['latency_ns'])/1000, steps=delta('steps'), fast=delta('fast'), misses=delta('misses'),
                lifetime_cpu_ms=row['lifetime']['cpu_us']/1000, hits=info.get('store',{}).get('hits',0),
                published=info.get('store',{}).get('published',0))


def pairs(rows):
    metrics = list(rows[0])[4:]
    for name, arms in study['studies'].items():
        by_arm = {a: {r['rotation']: r for r in rows if r['study']==name and r['arm']==a} for a in arms}
        extra = {'leaders': [('pair','work')], 'guards': [('omit','dense'),('observed','dense')],
                 'deployment': [('empty','grouped'),('warm','grouped'),('warm','empty')]}
        for candidate, base in [(a,'vm') for a in arms[1:]] + extra[name]:
            a, b = by_arm[candidate], by_arm[base]
            assert a.keys() == b.keys()
            for key in metrics:
                deltas = [a[i][key] - b[i][key] for i in sorted(a)]
                yield dict(study=name, arm=candidate, baseline=base, metric=key,
                           reference_median=median(r[key] for r in b.values()),
                           candidate_median=median(r[key] for r in a.values()),
                           paired_median=median(deltas), minimum=min(deltas), maximum=max(deltas),
                           negative=sum(x < 0 for x in deltas), rotations=len(deltas))


def table(path, rows):
    with path.open('w', newline='') as output:
        writer = csv.DictWriter(output, fieldnames=list(rows[0]), delimiter='\t', lineterminator='\n')
        writer.writeheader()
        writer.writerows(rows)


def run(path):
    raw = [json.loads(line) for line in path.read_text().splitlines()]
    calibration, rows, decision = audit(raw)
    profiles = calibration['policy']['programs']
    cohorts = calibration['policy']['leaders']
    members = [{k: p[k] for k in ('ordinal','file','calls','vm','direct','eligible','reason')} |
               dict(arms=','.join(a for a, keys in cohorts.items() if p['key'] in keys) or '-')
               for p in sorted(profiles, key=lambda p: -p['vm'])]
    workers = list(map(measurements, rows))
    table(path.with_suffix('.programs.tsv'), members)
    table(path.with_suffix('.workers.tsv'), workers)
    table(path.with_suffix('.pairs.tsv'), list(pairs(workers)))
    path.with_suffix('.decision.json').write_text(json.dumps(decision, indent=2)+'\n')
    print(path.name, 'verified workers', len(workers), 'programs', len(profiles), 'frozen choice', decision['choice'])


if __name__ == '__main__':
    run(Path(sys.argv[1]))
