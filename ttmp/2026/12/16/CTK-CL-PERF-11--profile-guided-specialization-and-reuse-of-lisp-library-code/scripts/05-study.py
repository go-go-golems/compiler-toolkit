"""Fresh process proof and paired policy study on a single, pinned service image."""
from hashlib import sha256
import json
from pathlib import Path
import runpy
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

here = Path(__file__).resolve().parent
proof = runpy.run_path(str(here/'05-policy.py'))
perf8 = here.parents[1]/'CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/scripts'
census = runpy.run_path(str(perf8/'01-drive.py'))
service, events = census['service'], census['events']
request = proof['request']
heldout = (here/'05-heldout.txt').read_bytes()
answer = b'((("api" 3 1 2 404 400) ("zeta" 2 1 1 400 400)) (2 6))\n'
assert answer != service['answer']
studies = {
    'leaders': ('vm', 'frequency', 'work', 'second', 'pair'),
    'guards': ('vm', 'dense', 'omit', 'observed'),
    'deployment': ('vm', 'grouped', 'empty', 'warm', 'frozen'),
}


def schedule(arms, measure):
    # One complete cyclic rotation balances every arm over worker positions.
    for i in range(len(arms) if measure else 1):
        for j in range(len(arms)):
            yield i, j, arms[(i+j) % len(arms)]


def reference(parent, pinned):
    for alternate in (False, True):
        root = parent/('heldout' if alternate else 'training')
        events['prepare'](root, pinned)
        if alternate:
            (root/'event-report/events.txt').write_bytes(heldout)
        reply = subprocess.check_output(['node', str(service['here']/'50-reference.mjs'), str(root)])
        assert reply == b'REPORT ' + (answer if alternate else service['answer']), reply


def execute(pinned, trial, label='check', commit='working-tree'):
    assert trial in ('reference', 'probe', 'check', 'measure')
    measure = trial == 'measure'
    with TemporaryDirectory(prefix='ctk-feedback-') as tmp:
        parent = Path(tmp)
        if trial == 'reference':
            reference(parent, pinned)
            print('SBCL', service['answer'].decode().strip(), answer.decode().strip())
            return
        image, cache = parent/'image', parent/'cache'
        events['prepare'](image, pinned)
        build = events['observe'](image, 'build', -1, 0, 'check', label, commit, service['producer'])
        events['verify_row'](build)
        inputs = build['inputs']
        source = build['source']
        image_key = build['image']
        profile = None

        def worker(action, arm, spec=None, study='proof', rotation=-1, position=0, changed=False):
            expected = answer if changed else service['answer']
            active = bool(spec and spec['members'])
            engine = ('entry' if spec['lazy'] else 'group') if active else 'vm'
            mode = 'measure' if measure and rotation >= 0 else 'check'
            names = dict(inputs)
            if changed:
                names['events.txt'] = sha256(heldout).hexdigest()
            with TemporaryDirectory(dir=tmp) as scratch:
                root = Path(scratch)/'system'
                shutil.copytree(image, root)
                if changed:
                    (root/'event-report/events.txt').write_bytes(heldout)
                if action in ('proof', 'deploy'):
                    (root/'app.feedback').write_bytes(profile)
                if spec is not None:
                    (root/'request.json').write_text(json.dumps(spec))

                def verify_inputs():
                    assert sha256((root/'app.core').read_bytes()).hexdigest() == image_key
                    for path, digest in names.items():
                        if path != 'pins':
                            assert sha256((root/'event-report'/path).read_bytes()).hexdigest() == digest
                verify_inputs()
                script, args = (perf8/'01-service.mjs', ['diagnostic', '']) if action == 'trace' else (
                    here/'05-worker.mjs', [action])
                packet = service['consumer'](root, engine, mode, position, script, args, expected)
                verify_inputs()
                row = dict(study=study, arm=arm, rotation=rotation, position=position, trial=mode, engine=engine,
                           image=image_key, source=source if not changed else sha256(json.dumps(names, sort_keys=True).encode()).hexdigest(),
                           inputs=names, label=label, commit=commit, **packet)
                if action == 'trace':
                    census['check_counts'](row)
                    return row
                if action == 'train':
                    (parent/'app.feedback').write_bytes((root/'app.feedback').read_bytes())
                assert 'profile' not in census['requests'](row)['after']
                service['verify_blocks'](row, expected)
                info = json.loads((root/'worker.json').read_text())
                row['info'] = info
                if action != 'raw':
                    assert info['profile']['image'] == image_key
                closed, ready = row['closed'], row['ready']
                assert closed['linked'] == closed['released'] and closed['liveBytes'] == 0
                if spec:
                    assert sorted(info['accepted']) == sorted(spec['members'])
                    count = len(ready['groups']) if spec['group'] else len(spec['members'])
                    if spec['group']:
                        assert ready['selected'] == len(spec['members'])
                    assert closed['linked'] == count
                    assert ready['installed'] == (0 if spec['lazy'] else count)
                    if spec.get('store'):
                        store = info['store']
                        assert store['hits'] + store['absent'] + store['invalid'] == count
                        assert store['published'] + store['skipped'] == store['absent'] + store['invalid']
                return row

        trace = worker('trace', 'diagnostic')
        train = worker('train', 'training')
        profile = (parent/'app.feedback').read_bytes()
        compilation = worker('proof', 'proof')
        policy = proof['rank'](trace, train['info'], compilation['info'])
        if not measure:
            print('PROFILE', image_key, 'calls', train['info']['profile']['calls'],
                  'programs', len(policy['programs']), 'eligible', policy['criterion'],
                  'operator', policy['operator'], flush=True)
            print('LEADERS', {k:[int(key.split(':')[1]) for key in keys] for k, keys in policy['leaders'].items()}, flush=True)

        # Size the store from the actual linked products and SHA-256 headers.
        base = request(policy, 'grouped')
        plain = worker('deploy', 'grouped', base)
        links = plain['closed']['linked']
        assert 0 < links < len(base['members'])
        code_bytes = census['requests'](plain)['after']['native']['bytes']
        capacity = code_bytes + sha256().digest_size * links
        cache.mkdir(mode=0o700)

        def product(path, revision=commit):
            return dict(directory=str(path), build=revision, capacity=capacity)

        warm = dict(base, store=product(cache))
        publish = worker('deploy', 'publish', warm)
        assert publish['info']['store']['published'] == links
        hit = worker('deploy', 'hit', warm, changed=True)
        assert hit['info']['store']['hits'] == links
        assert sum(p.stat().st_size for p in cache.glob('*.window')) == capacity
        new_build = worker('deploy', 'revision', dict(base, store=product(cache, commit+'-changed')))
        assert new_build['info']['store']['absent'] == links
        new_code = worker('deploy', 'sites', dict(warm, omit=policy['operator']))
        assert new_code['info']['store']['absent'] > 0
        lazy = worker('deploy', 'lazy', request(policy, 'lazy'))
        assert lazy['ready']['installed'] == 0 and lazy['closed']['linked'] == len(base['members'])
        if not measure:
            print('PRODUCTS', 'linked', links, 'bytes', code_bytes, 'capacity', capacity,
                  'hits', hit['info']['store']['hits'], 'new build misses', new_build['info']['store']['absent'],
                  'new site misses', new_code['info']['store']['absent'], flush=True)
        if trial == 'probe':
            return

        if measure:
            reference(parent, pinned)
            service['emit'](dict(kind='calibration', build=build, trace=trace, training=train, proof=compilation,
                                 policy=policy, profile=dict(bytes=len(profile), sha256=sha256(profile).hexdigest()),
                                 products=[plain, publish, hit, new_build, new_code, lazy],
                                 answers=[s.decode().strip() for s in (service['answer'], answer)]))
        candidates = []
        for study, arms in studies.items():
            changed = study == 'deployment'
            if changed:
                decision = proof['choose'](candidates) if measure else dict(choice='vm')
                if measure:
                    service['emit'](dict(kind='decision', **decision))
            for i, j, arm in schedule(arms, measure):
                selected = decision['choice'] if arm == 'frozen' else arm
                spec = request(policy, selected)
                if arm == 'empty':
                    directory = parent/f'empty-{i}'
                    directory.mkdir(mode=0o700)
                    spec['store'] = product(directory)
                if arm == 'warm':
                    spec = warm
                action = 'raw' if arm == 'vm' else 'deploy'
                row = worker(action, arm, None if action == 'raw' else spec, study, i, j, changed)
                if arm in ('empty', 'warm'):
                    assert row['info']['store']['hits' if arm == 'warm' else 'published'] == links
                if measure:
                    service['emit'](row)
                    if not changed:
                        candidates.append(row)
                else:
                    b = census['requests'](row)
                    print('ARM', study, arm, 'links', row['closed']['linked'],
                          'dispatches', b['after']['instructions']-b['before']['instructions'], flush=True)


if __name__ == '__main__':
    execute(Path(sys.argv[1]), *sys.argv[2:])
