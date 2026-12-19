"""Run the same application against isolated releases from one Gate request.

The original PERF-01 worker owns the answers, input identity, per-process
measurements and phase checks. This script owns deployment and pairing.
"""
from hashlib import sha256
from itertools import permutations
import json
from pathlib import Path
import runpy
import shutil
from statistics import median
from subprocess import run
import sys
from tempfile import TemporaryDirectory

here = Path(__file__).resolve().parent
worker = here.parents[1] / 'CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/scripts/03-events.mjs'
events = runpy.run_path(str(worker.with_suffix('.py')))
variants = ('original', 'compact', 'integrated')
steps = ('build', *events['policies'])
overlay = '25c18d24767488ddf5860952bc6a228b201c042e18f116b2e74590db2f9129b3'
heap = 'apps/common-lisp/src/world/heap.ts'


def stage(root, variant, changes):
    # The fixed release closure and stage script are the same ones exercised
    # in CL-018 81-roots.mjs. No workspace from the developer installation
    # supplies a module to a staged worker.
    app = 'apps/common-lisp'
    source = root / 'src' / variant
    release = root / variant
    files = ['package.json','package-lock.json','LICENSE', app+'/scripts/stage.ts',
             app+'/scripts/embed-library.ts', app+'/lib', app+'/examples/counter.lisp', app+'/docs/install.md']
    for name in [app,'packages/run','packages/toolkit','packages/mid','packages/backend','packages/rv32']:
        files += [name+'/src', name+'/package.json']
    for name in files:
        dest = source / name
        if Path(name).is_dir():
            shutil.copytree(name, dest)
        else:
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(name, dest)
    for name, spec in changes.items():
        dest = source / name
        assert sha256(dest.read_bytes()).hexdigest() == spec['candidate'], name
        if variant == 'integrated' or (variant == 'compact' and name == heap):
            continue
        if spec['original'] is None:
            dest.unlink()
        else:
            dest.write_text(spec['original'])
    run(['node', app+'/scripts/stage.ts', str(release)], cwd=source, check=True, stdout=sys.stderr)
    manifest = sha256((release/'SHA256SUMS').read_bytes()).hexdigest()
    run(['sha256sum','--quiet','-c','SHA256SUMS'],cwd=release, check=True)
    run(['npm','ci','--offline','--ignore-scripts','--no-fund','--no-audit','--cache',str(root/'cache')],
        cwd=release, check=True, stdout=sys.stderr)
    program = release / worker.name
    shutil.copyfile(worker, program)
    return program, manifest


def design(trial):
    orders = list(permutations(variants)) if trial == 'measure' else [variants]
    for i, order in enumerate(orders):
        consumers = steps[1:]
        if i % 2:
            consumers = consumers[::-1]
        for step in ('build', *consumers):
            for pos, variant in enumerate(order):
                yield i, step, pos, variant


def verify(rows):
    identity, = {(r['version'], r['label'], r['commit'], r['trial'], r['overlay']) for r in rows}
    assert identity[-1] == overlay
    assert [(r['rotation'], r['engine'], r['position'], r['variant']) for r in rows] == list(design(identity[3]))
    manifests, images = {}, {}
    for row in rows:
        events['verify_row'](row)
        variant, i = row['variant'], row['rotation']
        assert manifests.setdefault(variant, row['manifest']) == row['manifest']
        assert len(row['image']) == len(row['manifest']) == 64
        if row['engine'] == 'build':
            if row['position'] == 0:
                images[i] = row['image']
        else:
            assert row['image'] == images[i]
    assert len(set(manifests.values())) == len(variants)
    return identity, manifests


def execute(pinned, trial, label='check', revision='check'):
    raw = (here/'22-sources.json').read_bytes()
    assert sha256(raw).hexdigest() == overlay
    changes = json.loads(raw)['entries']
    with TemporaryDirectory(prefix='cl-revisions-') as tmp:
        root = Path(tmp)
        tools = {v: stage(root, v, changes) for v in variants}
        rows = []
        for i, engine, pos, variant in design(trial):
            folder = root / str(i) / engine / variant
            if engine == 'build':
                events['prepare'](folder, pinned)
                if pos == 0:
                    shared = folder
            else:
                shutil.copytree(shared, folder)
            binary, manifest = tools[variant]
            row = events['observe'](folder, engine, i, pos, trial, label, revision, binary)
            row.update(variant=variant, overlay=overlay, manifest=manifest)
            events['verify_row'](row)
            rows.append(row)
            print(json.dumps(row,separators=(',',':')),flush=True)
            if folder != shared:
                shutil.rmtree(folder)
            if pos == len(variants)-1 and engine == ('application' if i%2==0 else 'vm'):
                shutil.rmtree(shared)
        verify(rows)


def metrics(row):
    phases = row['phases']
    result = dict(process_ms=row['wall_us']/1000, peak_mib=max(p['peakKiB'] for p in phases)/1024,
                  allocations=phases[-1]['heap']['allocations'], collections=phases[-1]['heap']['collections'])
    if row['engine'] != 'build':
        result['through_first_ms'] = row['first_us']/1000
    for p in phases:
        if p['phase'] != 'close':
            result[p['phase']+'_ms'] = p['wall_us']/1000
    result['phase_cpu_ms'] = sum(p['cpu_us'] for p in phases)/1000
    return result


def audit(path):
    rows = [json.loads(line) for line in path.read_text().splitlines()]
    identity, manifests = verify(rows)
    assert identity[3] == 'measure'
    print(*identity, len(rows), 'processes')
    for variant in variants:
        print(variant, manifests[variant])
    index = {(r['engine'],r['rotation'],r['variant']): metrics(r) for r in rows}
    orders = sorted({r['rotation'] for r in rows})
    print('engine','metric',*variants,'candidate - original','compact - original','candidate - compact',sep='\t')
    for step in steps:
        for metric in index[step,0,variants[0]]:
            series = [[index[step,i,v][metric] for i in orders] for v in variants]
            def change(a, b):
                d = [x-y for x,y in zip(series[a],series[b])]
                return (f'{median(d):.4f} [{min(d):.4f}, {max(d):.4f}] '
                        f'{sum(x<0 for x in d)}/{sum(x==0 for x in d)}/{sum(x>0 for x in d)}')
            print(step,metric,*(f'{median(values):.4f}' for values in series),change(2,0),change(1,0),change(2,1),sep='\t')


if __name__ == '__main__':
    if sys.argv[1] == 'audit':
        audit(Path(sys.argv[2]))
    else:
        execute(Path(sys.argv[1]), *sys.argv[2:])
