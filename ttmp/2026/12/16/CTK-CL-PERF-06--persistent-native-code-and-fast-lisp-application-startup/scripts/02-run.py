"""Fresh-process product study. Gate correctness uses no clocks."""
from hashlib import sha256
import json
from pathlib import Path
from shutil import copytree
from subprocess import Popen, PIPE
import sys
from tempfile import TemporaryDirectory
from time import perf_counter

here = Path(__file__).resolve().parent
fixture = Path('ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/03-workload.lisp')
policies = ['vm', 'plain', 'empty', 'warm']


def checksum(path):
    return sha256(path.read_bytes()).hexdigest()


def check(r):
    if r['choice'] == 'build':
        return
    if r['work'] == 'scalar':
        n = 256
        result = sum(x*x + (n-x)**2 for x in range(n))
        assert r['first'] == r['second'] == result and [r['edit'], r['old']] == [21, 5], r
    elif r['work'] == 'asdf':
        expected = {'base': (42,1), 'macro': (43,2), 'helper': (45,3)}
        assert (r['first'], r['loaded']) == expected[r['generation']], r
        assert r['first'] == r['second'] and r['independent'] == 7, r
    else:
        value = 50 if r['choice'] == 'warm' else 40
        assert (r['first'], r['second']) == (value+2, value+4), r
    if r['choice'] in ('warm','empty'):
        counts = r['store']
        assert counts['hits'] + counts['published'] == len(r['groups']), r
        assert counts['skipped'] == counts['invalid'] == 0, r
        if r['generation'] == 'base':
            assert counts['hits'] == (0 if r['choice'] == 'empty' else len(r['groups'])), r
    if r['mode'] == 'profile':
        stages = {e['name']: e['runs'] for e in r['phases']['restore']['stages']}
        links = len(r['groups'])
        rebuilt = sum(not g['hit'] for g in r['groups'])
        assert stages.get('stage/window.open', 0) == links, stages
        for name in ('target', 'assemble'):
            assert stages.get('stage/window.' + name, 0) == rebuilt, stages
        assert stages['stage/bytecode'] == stages['stage/cl.verify-bytecode'] > 0


def study(folder, work, pinned, label='', revision=''):
    timed = bool(label)
    base = folder/'system' if work == 'asdf' else fixture
    if work == 'asdf':
        copytree(pinned/'cl-asdf', base/'cl-asdf')
        copytree(here/'02-sample', base/'sample')
    image = str(folder/'application.core-')
    shared = folder/'shared'
    shared.mkdir(mode=0o700)
    generations = ['base', 'macro', 'helper'] if work == 'asdf' else ['base']
    images = {}

    def run(choice, order, position, generation='base', profile=False):
        directory = shared
        if choice == 'empty' and order >= 0:
            directory = folder/('empty-' + str(order))
            directory.mkdir(mode=0o700)
        metrics = ('profile' if profile else 'time') if timed else 'check'
        command = ['node','--conditions=ctk-source','--stack-size=4000',str(here/'02-application.mjs'),
            work,str(base),image,str(directory),'perf06-v1-' + (revision or 'isolated-check'),
            metrics,choice,generation]
        before = perf_counter() if timed else None
        first_ms = None
        with Popen(command, stdout=PIPE, text=True) as worker:
            if choice != 'build':
                line = worker.stdout.readline()
                if timed:
                    first_ms = (perf_counter() - before) * 1000
                assert line.startswith('ANSWER '), (choice, line)
            lines = worker.stdout.read().splitlines()
            assert worker.wait() == 0, command
            process_ms = (perf_counter() - before)*1000 if timed else None
        answer, = [line[7:] for line in lines if line.startswith('RECORD ')]
        row = json.loads(answer)
        assert (row['work'], row['choice'], row['generation'], row['mode']) == (work, choice, generation, metrics)
        check(row)
        if choice == 'build':
            images.update({g: checksum(Path(image + g)) for g in generations})
        path = Path(image + generation)
        assert checksum(path) == images[generation]
        disk = sum(p.stat().st_size for p in directory.glob('*.window')) if 'store' in row else 0
        row.update(label=label, revision=revision, order=order, position=position,
                   image=images[generation], imageBytes=path.stat().st_size,
                   disk=disk, launchMs=first_ms, processMs=process_ms)
        if timed:
            print(json.dumps(row, separators=(',',':')), flush=True)
        else:
            print('checked',work,choice,generation,row.get('plan', row['groups']),flush=True)

    run('build', -1, -1)
    run('empty', -1, 0)  # Publisher for all warm trials. Always a separate process.
    if work == 'binding':
        run('warm', -1, 1)
        return
    for order in range(len(policies) if timed else 1):
        for pos, choice in enumerate(policies[order:] + policies[:order]):
            run(choice, order, pos)
    if timed:
        for pos, choice in enumerate(['vm','plain','warm']):
            run(choice, -2, pos, profile=True)
    for pos, gen in enumerate(generations[1:]):
        run('warm', -3, pos, gen)
        run('warm', -4, pos, gen)


if __name__ == '__main__':
    for case in ['binding', 'scalar', 'asdf']:
        with TemporaryDirectory(prefix='ctk-products-') as folder:
            study(Path(folder), case, Path(sys.argv[1]), *sys.argv[2:])
