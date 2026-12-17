"""Staged machine overlays. The original service owns warmup, replies, clocks and counters."""
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import runpy
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

here = Path(__file__).resolve().parent
previous = here.parents[1]/'CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts'
profile = here.parents[1]/'CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/scripts'
install = runpy.run_path(str(previous/'22-revisions.py'))['stage']
protocol = runpy.run_path(str(profile/'01-drive.py'))
service, events = protocol['service'], protocol['events']
direct = ('base','ordinary','multi','all')
snapshot = ('base','snapshot','multi','all')
machine = 'apps/common-lisp/src/world/machine.ts'
pinned_machine = '9f14e96f49d61776c9994594b33fa4669e286fe21c4d490cae678021e741f530'
copy = """
function copyArguments(stack: Packet[], first: number): Word[] {
  const args: Word[] = [];
  for (let i = first; i < stack.length; i++) {
    const packet = stack[i];
    for (let j = 0, n = packet.length; j < n; j++)
      if (j in packet) args.push(packet[j]);
  }
  return args;
}
"""
flatten = """
function flattenArguments(packets: Packet[]): Word[] {
  const args: Word[] = [];
  for (let i = 0; i < packets.length; i++) {
    if (!(i in packets)) continue;
    const packet = packets[i];
    for (let j = 0, n = packet.length; j < n; j++)
      if (j in packet) args.push(packet[j]);
  }
  return args;
}
"""


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def overlay(source, variant):
    assert sha256(source.encode()).hexdigest() == pinned_machine
    assert variant in direct or variant in snapshot
    if variant == 'base':
        return source
    declaration = 'type Packet = Word[];\n'
    old = 'stack.slice(start + 1).flat()'
    new = 'copyArguments(stack, start + 1)'
    assert source.count(declaration) == source.count(old) == 1
    if variant == 'snapshot':
        return source.replace(declaration,declaration+flatten).replace(old,'flattenArguments(stack.slice(start + 1))')
    if variant != 'all':
        op = 'call' if variant == 'ordinary' else 'mvCall'
        new = f"op.op === '{op}' ? {new} : {old}"
    return source.replace(declaration,declaration+copy).replace(old,new)


def stage(root, variant, check):
    selected = overlay(Path(machine).read_text(),variant)
    changes = {machine: dict(candidate=pinned_machine, original=selected)}
    producer, manifest = install(root,variant,changes)
    release = producer.parent
    assert (release/machine).read_text() == selected
    worker = release/'50-ctk.mjs'
    shutil.copyfile(previous/worker.name,worker)
    if check:
        worker = release/'40-probe.mjs'
        shutil.copyfile(here/worker.name,worker)
        shutil.copyfile(profile/'01-ledger.mjs',release/'01-ledger.mjs')
        subprocess.run(['node','--conditions=ctk-source','--stack-size=4000',worker,'packets',variant],
                       check=True,cwd=release,stdout=sys.stderr)
    # Inspect the staged manifest both to prove that the modules really
    # differ and to pin the invariant portion of each installation.
    lines = (release/'SHA256SUMS').read_text().splitlines()
    common = [line for line in lines if not line.endswith('  '+machine)]
    assert len(common)+1 == len(lines)
    return producer, worker, dict(manifest=manifest, machine=digest(release/machine),
                                  common=sha256('\n'.join(common).encode()).hexdigest())


def schedule(trial, variants):
    for i in range(len(variants) if trial == 'measure' else 1):
        for pos, shift in enumerate([0,1,3,2]):
            yield i,pos,variants[(i+shift)%len(variants)]


def verify(build, rows, trial, *, machine_source):
    events['verify_row'](build)
    assert build['engine'] == 'build' and build['trial'] == 'check'
    variants = snapshot if any(r['choice']=='snapshot' for r in rows) else direct
    assert [(r['rotation'],r['position'],r['choice']) for r in rows] == list(schedule(trial,variants))
    installed = {}
    work = {}
    for row in rows:
        service['verify'](row)
        assert row['engine'] == 'vm' and row['trial'] == trial
        assert row['ready']['version'] == build['version']
        for field in ('image','source','inputs','label','commit'):
            assert row[field] == build[field]
        name = row['choice']
        assert installed.setdefault(name,row['install']) == row['install']
        for b in row['blocks']:
            before,after = b['before'],b['after']
            delta = {k:after[k]-before[k] for k in ('instructions','calls','cells')}
            delta['allocations'] = after['heap']['allocations']-before['heap']['allocations']
            if b['command'] == 'PING':
                assert not any(delta.values())
            if trial == 'check':
                # An untimed observer from PERF-08 records every opcode.
                ops = Counter()
                for fn in after['profile']['rows']:
                    ops.update(fn['ops'])
                delta['ops'] = dict(ops)
            else:
                assert 'profile' not in before and 'profile' not in after
            assert work.setdefault(b['command'],delta) == delta, (name,delta,work)
        if trial == 'check':
            protocol['check_counts'](row)
    for name, values in installed.items():
        assert values['machine'] == sha256(overlay(machine_source,name).encode()).hexdigest()
        assert all(len(v) == 64 for v in values.values())
    assert len({v['common'] for v in installed.values()}) == 1
    assert len({v['manifest'] for v in installed.values()}) == len(variants)
    assert len({v['machine'] for v in installed.values()}) == len(variants)
    return work


def execute(pinned, trial, label='check', commit='working-tree', *, variants=direct):
    assert trial in ('check','measure')
    check = trial == 'check'
    with TemporaryDirectory(prefix='ctk-args-') as tmp:
        root = Path(tmp)
        tools = {v:stage(root,v,check) for v in variants}
        source = root/'image'
        events['prepare'](source,pinned)
        build = events['observe'](source,'build',-1,0,'check',label,commit,tools['base'][0])
        events['verify_row'](build)
        rows = []
        if not check:
            service['emit'](build)
        for i,pos,name in schedule(trial,variants):
            _, worker, install_info = tools[name]
            with TemporaryDirectory(dir=root) as scratch:
                system = Path(scratch)/'system'
                shutil.copytree(source,system)

                def inputs():
                    assert digest(system/'app.core') == build['image']
                    for path, expected in events['inputs'].items():
                        if path != 'pins':
                            assert digest(system/'event-report'/path) == expected

                inputs()
                packet = service['consumer'](system,'vm',trial,pos,worker)
                inputs()
                row = dict(engine='vm',trial=trial,label=label,commit=commit,source=build['source'],
                           inputs=build['inputs'],image=build['image'],rotation=i,position=pos,
                           choice=name,install=install_info,**packet)
                service['verify'](row)
                rows.append(row)
                if check:
                    print('CHECK',name,json.dumps(install_info,sort_keys=True),flush=True)
                else:
                    service['emit'](row)
        work = verify(build,rows,trial,machine_source=Path(machine).read_text())
        if check:
            print('IMAGE',build['image'],build['version'])
            print('WORK',json.dumps(work,sort_keys=True))


if __name__ == '__main__':
    execute(Path(sys.argv[1]),*sys.argv[2:])
