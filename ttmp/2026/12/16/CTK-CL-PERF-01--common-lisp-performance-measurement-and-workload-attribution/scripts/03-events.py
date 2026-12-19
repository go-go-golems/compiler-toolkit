"""Check or measure a pinned application. The same reader audits replayed rows.

Gate supplies the pinned tree. A plain 'check' does not read clocks. Offline:
    python3 03-events.py audit path/to/measurements.jsonl
"""
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
import time

here = Path(__file__).resolve().parent
app = here.parents[5]/'apps/common-lisp/examples/event-report'
pins = here.parents[2]/'15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/01-systems.json'
inputs = {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(app.iterdir()) if p.is_file()}
inputs['pins'] = hashlib.sha256(pins.read_bytes()).hexdigest()
sample = hashlib.sha256(json.dumps(inputs, sort_keys=True).encode()).hexdigest()
policies = ['vm', 'application']
changes = ['/event-report/'+name+'.lisp' for name in ('rules', 'parser', 'summary')]


def oracle():
    # Token positions independently of the regular expression in parser.lisp.
    observed = []
    for line in (app/'events.txt').read_text().splitlines():
        tokens = list(re.finditer(r'\S+', line))
        if len(tokens) != 6:
            observed.append('NIL')
            continue
        date, service, verb, url, status, duration = tokens
        assert duration.group().endswith('ms')
        start = [service.start(), status.start(), duration.start()]
        end = [service.end(), status.end(), duration.end()-2]
        observed.append('(0 %d (%d %d %d) (%d %d %d))' % (len(line), *start, *end))
    return '('+' '.join(observed)+')'


def report(slow):
    return f'((("api" 3 1 {slow} 300 249) ("ledger" 2 1 1 510 510) ("worker" 1 0 0 12 12)) (3))'


def verify(rows):
    # Each row describes one independent process, including cumulative
    # counters at its boundaries. Do not sum resident readings or high water.
    identity, = {(r['label'], r['commit'], r['version'], r['image'], r['trial']) for r in rows}
    timed = identity[-1] == 'measure'
    assert len(identity[3]) == 64
    expected = [('build', -1, 0)]
    for i in range(len(policies) if timed else 1):
        expected.extend((mode, i, j) for j, mode in enumerate(policies[i:]+policies[:i]))
    assert [(r['engine'], r['rotation'], r['position']) for r in rows] == expected
    for row in rows:
        verify_row(row)
    return identity


def verify_row(row):
    """Check a single process independently of the surrounding trial design."""
    assert row['source'] == sample and row['inputs'] == inputs
    timed = row['trial'] == 'measure'
    policy = row['engine']
    phases = row['phases']
    want = ('bootstrap cold features warm save close' if policy == 'build' else
            'restore first repeat scan edit edited warm again close').split()
    assert [p['phase'] for p in phases] == want
    by = {p['phase']:p for p in phases}
    assert all((p['wall_us'] > 0) == timed and p['cpu_us'] >= 0 for p in phases)
    assert (row['wall_us'] > 0) == timed
    assert by['warm']['compiled'] == [], by['warm']['compiled']
    final = by['close']['target']
    assert final['liveBytes'] == 0 and final['released'] == final['linked']
    if policy == 'build':
        assert by['save']['result'] > 0 and by['cold']['compiled']
        return
    assert (row['first_us'] > 0) == timed
    assert row['first_us'] <= row['wall_us']
    assert by['scan']['result'] == oracle(), by['scan']['result']
    assert by['edit']['compiled'] == changes, by['edit']['compiled']
    for phase in ['first', 'repeat', 'edited', 'again']:
        p = by[phase]
        assert p['result'] == report(1 if phase in ('first','repeat') else 2), p['result']
        before = phases[want.index(phase)-1]['target']
        assert (p['target']['invocations'] > before['invocations']) == (policy == 'application')
    assert by['restore']['target']['linked'] == 0
    assert (final['linked'] > 0) == (policy == 'application')


def prepare(root, pinned):
    for name in ('cl-asdf','cl-alexandria','cl-ppcre'):
        shutil.copytree(pinned/name, root/name)
    shutil.copytree(app,root/'event-report')


def observe(root, engine, rotation, position, trial, label, revision, driver):
    def clock():
        return time.perf_counter_ns() if trial == 'measure' else 0
    first = None
    command = ['node','--conditions=ctk-source','--stack-size=4000',str(driver),engine,trial]
    start = clock()
    with subprocess.Popen(command, cwd=root, text=True, stdout=subprocess.PIPE) as p:
        packets = []
        for line in p.stdout:
            if line.strip() == 'FIRST-REPORT':
                first = (clock()-start)/1000
            elif line.startswith('OBSERVATIONS '):
                packets.append(json.loads(line.split(' ', 1)[1]))
            else:
                print(line.rstrip(), file=sys.stderr)
        if p.wait():
            raise subprocess.CalledProcessError(p.returncode, command)
    elapsed = (clock()-start)/1000
    packet, = packets
    digest = hashlib.sha256((root/'app.core').read_bytes()).hexdigest()
    row = dict(engine=engine, rotation=rotation, position=position, label=label, commit=revision,
               source=sample, inputs=inputs, trial=trial, image=digest, first_us=first, wall_us=elapsed, **packet)
    return row


def execute(pinned, trial, label, revision):
    timed = trial == 'measure'
    def worker(root, engine, rotation, position):
        row = observe(root, engine, rotation, position, trial, label, revision, here/'03-events.mjs')
        print(json.dumps(row,separators=(',',':')), flush=True)
        return row
    with TemporaryDirectory(prefix='ctk-perf-events-') as tmp:
        root = Path(tmp)/'producer'
        prepare(root, pinned)
        rows = [worker(root, 'build', -1, 0)]
        for i in range(len(policies) if timed else 1):
            for j, mode in enumerate(policies[i:]+policies[:i]):
                with TemporaryDirectory(dir=tmp) as folder:
                    copy = Path(folder)/'system'
                    shutil.copytree(root, copy)
                    rows.append(worker(copy, mode, i, j))
    verify(rows)


def audit(rows):
    print(*verify(rows))
    print('engine\torder\tposition\tthrough_first_ms\tphase\twall_ms\tcpu_ms\tinvokes\tregions\tlinks\twords_in\twords_out\tallocations\tcollections\tused_words\tpeak_mib')
    for r in rows:
        previous = {}
        for p in r['phases']:
            def delta(owner, key):
                return p[owner][key]-previous.get(owner, {}).get(key, 0)
            print(r['engine'],r['rotation'],r['position'],(r['first_us'] or 0)/1000,
                  p['phase'],p['wall_us']/1000,p['cpu_us']/1000,
                  *(delta('target', key) for key in ['invocations','regions','linked','wordsIn','wordsOut']),
                  delta('heap','allocations'),delta('heap','collections'),p['heap']['usedWords'],p['peakKiB']/1024,sep='\t')
            previous = p


if __name__ == '__main__':
    if sys.argv[1] == 'audit':
        audit([json.loads(s) for s in Path(sys.argv[2]).read_text().splitlines()])
    elif sys.argv[2] == 'check':
        execute(Path(sys.argv[1]), 'check', 'check', 'working-tree')
    else:
        assert sys.argv[2] == 'measure'
        execute(Path(sys.argv[1]), 'measure', *sys.argv[3:])
