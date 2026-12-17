"""Separate preparation costs in fresh processes with the same short service protocol."""
import csv
from hashlib import sha256
import json
from pathlib import Path
import runpy
import shutil
from statistics import median
import sys
from tempfile import TemporaryDirectory
from time import perf_counter_ns

here = Path(__file__).resolve().parent
shared = runpy.run_path(str(here/'05-study.py'))
service, events = shared['service'], shared['events']
arms = ('raw', 'digest', 'read', 'train', 'proof')


def execute(pinned, trial, label='check', commit='working-tree'):
    assert trial in ('check', 'measure')
    measured = trial == 'measure'
    with TemporaryDirectory(prefix='ctk-profile-cost-') as tmp:
        parent = Path(tmp)
        image = parent/'image'
        events['prepare'](image, pinned)
        build = events['observe'](image, 'build', -1, 0, 'check', label, commit, service['producer'])
        events['verify_row'](build)
        profile = None

        def run(action, i, j):
            mode = 'setup' if measured and i >= 0 else 'check'
            with TemporaryDirectory(dir=tmp) as scratch:
                root = Path(scratch)/'system'
                shutil.copytree(image, root)
                if action in ('read', 'proof'):
                    (root/'app.feedback').write_bytes(profile)
                if mode == 'setup':
                    start = perf_counter_ns()
                packet = service['consumer'](root, 'vm', mode, j, here/'05-worker.mjs', [action])
                if mode == 'setup':
                    packet['process_ns'] = perf_counter_ns() - start
                assert sha256((root/'app.core').read_bytes()).hexdigest() == build['image']
                info = json.loads((root/'worker.json').read_text())
                row = dict(arm=action, rotation=i, position=j, trial=mode, engine='vm',
                           image=build['image'], source=build['source'], inputs=build['inputs'], info=info, **packet)
                service['verify'](row)
                if action == 'train':
                    if profile is None:
                        (parent/'baseline.feedback').write_bytes((root/'app.feedback').read_bytes())
                    else:
                        assert info['observed'] == baseline['info']['observed']
                if action in ('train', 'read', 'proof') and profile:
                    assert info['profile'] == baseline['info']['profile']
                if action == 'proof':
                    assert sorted(p['key'] for p in info['proofs']) == sorted(p['key'] for p in baseline['info']['observed'])
                if action == 'digest':
                    assert info['profile'] == dict(image=build['image'], programs=0, calls=0)
                if mode == 'setup':
                    assert 0 <= info['prepare_ns'] < row['process_ns']
                    assert 0 < info['restore_ns'] < row['process_ns']
                else:
                    assert 'prepare_ns' not in info and 'restore_ns' not in info
                return row

        baseline = run('train', -1, 0)
        profile = (parent/'baseline.feedback').read_bytes()
        if measured:
            service['emit'](dict(build=build, profile_sha256=sha256(profile).hexdigest(), baseline=baseline,
                                 profile_bytes=len(profile), image_bytes=(image/'app.core').stat().st_size))
        for i, j, action in shared['schedule'](arms, measured):
            row = run(action, i, j)
            if measured:
                service['emit'](row)
            else:
                print('ARM', action, 'profile', row['info'].get('profile'), flush=True)


def analyze(path):
    first, *rows = [json.loads(line) for line in path.read_text().splitlines()]
    events['verify_row'](first['build'])
    assert [(r['rotation'], r['position'], r['arm']) for r in rows] == list(shared['schedule'](arms, True))
    workers = []
    for row in rows:
        assert row['image'] == first['build']['image'] and row['trial'] == 'setup'
        service['verify'](row)
        info = row['info']
        if row['arm'] in ('read','train','proof'):
            assert info['profile'] == first['baseline']['info']['profile']
        workers.append(dict(arm=row['arm'], rotation=row['rotation'], position=row['position'],
                            prepare_ms=info['prepare_ns']/1e6, restore_ms=info['restore_ns']/1e6,
                            process_ms=row['process_ns']/1e6, peak_mib=row['lifetime']['peak_rss_kib']/1024))
    comparisons = []
    for arm, control in [('digest','raw'), ('read','digest'), ('train','digest'), ('proof','read'), ('read','raw')]:
        for metric in list(workers[0])[3:]:
            a, b = ({w['rotation']: w[metric] for w in workers if w['arm']==k} for k in (arm, control))
            assert a.keys() == b.keys()
            delta = [a[i]-b[i] for i in sorted(a)]
            comparisons.append(dict(arm=arm, baseline=control, metric=metric, reference_median=median(b.values()),
                                    candidate_median=median(a.values()), paired_median=median(delta),
                                    minimum=min(delta), maximum=max(delta), negative=sum(d < 0 for d in delta)))
    for ext, records in [('workers', workers), ('pairs', comparisons)]:
        with path.with_suffix('.'+ext+'.tsv').open('w', newline='') as output:
            table = csv.DictWriter(output, fieldnames=list(records[0]), delimiter='\t', lineterminator='\n')
            table.writeheader()
            table.writerows(records)
    print('verified', len(workers), 'workers', first['image_bytes'], 'image bytes',
          first['profile_bytes'], 'feedback bytes')


if __name__ == '__main__':
    if sys.argv[1] == 'read':
        analyze(Path(sys.argv[2]))
    else:
        execute(Path(sys.argv[1]), *sys.argv[2:])
