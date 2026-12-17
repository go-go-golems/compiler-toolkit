"""Compare the planning census to the corresponding full RT results, by identity."""
from pathlib import Path
import json
import re
import runpy
import subprocess
import sys
from tempfile import TemporaryDirectory

scripts = Path(__file__).resolve().parent
src = scripts.parent / 'sources'
perf = runpy.run_path(str(scripts/'02-compare.py'))
join = perf['join']
reader = join['reference'] / 'scripts/03-ledger.py'
selection = ['symbols', 'eval-and-compile', 'data-and-control-flow']


def verify(arch, host, temp):
    source = src / f'18-scope-{arch}.txt'
    probe = src / f'18-probe-{arch}.txt'
    for path, prefix, case, request in [(probe, 'POSITIVE', 'scope-probe', 'r11103'),
                                       (source, 'SCOPE', 'stack-scope', 'r11108')]:
        lines = path.read_text().splitlines()
        assert re.fullmatch(rf'{request} cl/{case} @{arch} \(job j[0-9]+ on {host}\): its items passed', lines[0])
        marker = '    | '+prefix+' '
        item, = [json.loads(s[len(marker):]) for s in lines if s.startswith(marker)]
        if path == probe:
            assert item['plans'] == item['decisions'] > 0
            print(arch,'positive control',item)
        else:
            counts = item

    # CL-018 owns the input digests, ordered starts, terminal results, per-chapter
    # totals and failure details. The comparison here is only the new question.
    output = temp / 'scope'
    full = temp / 'all'
    for path, dest in [(source, output),(src/f'r10823/15-native-{arch}.gate.txt', full)]:
        subprocess.run([sys.executable, '-B', reader, path, '--packed', '--save', dest], check=True)
    a,b = (stem.with_suffix('.txt').read_text().splitlines() for stem in (output,full))
    assert a[:4] == b[:4]
    assert a[4].split()[1:4] == b[4].split()[1:4] and a[4].split()[1:3] == ['native',arch]
    assert a[4].split()[4].split(',') == selection and b[4].split()[4] == 'all'
    observed, baseline = (join['indexed'](stem.with_suffix('.tsv')) for stem in (output,full))
    expected = {key: row for key,row in baseline.items() if row['chapter'] in selection}
    assert list(expected) == list(observed)
    for name, row in observed.items():
        for key in ('chapter', 'reference', 'result'):
            assert row[key] == expected[name][key], (arch, name, key)
    failures, known = (json.loads(stem.with_suffix('.json').read_text()) for stem in (output,full))
    assert failures == {key: value for key,value in known.items() if key in expected}
    samples, original = (perf['coverage'](stem,True) for stem in (output,full))
    assert samples == {key: value for key,value in original.items() if key in expected}
    assert counts['names'] == len(samples)
    for i, key in enumerate(('runs','calls'),1):
        assert counts[key] == sum(values[i] for values in samples.values())
    assert counts['decisions'] == counts['plans']
    assert counts['functions'] == counts['top'] + counts['unnamed'] + counts['named']
    assert counts['named'] == counts['specialized'] + counts['capturedOrVariable'] + counts['remaining']
    print(arch,'verified',counts,'failure payloads',len(failures),flush=True)
    for k in ('native_invocations','native_entries'):
        values = [int(observed[n][k]) for n in samples]
        print(arch,k,sum(values),'positive cases',sum(x>0 for x in values),'changed',
              sum(observed[n][k] != expected[n][k] for n in samples),flush=True)
    return counts, list(samples)


def dispatch(arch, host, temp, counts, cases):
    # Read a second run with a per-executable wrapper installed on the
    # selected plans only. Verify the same order and coverage before
    # associating the compile-time position with an active test.
    for tag,case,request in [('19-entry-probe','scope-probe','r11126'),('19-dispatch','stack-scope','r11130')]:
        path = src / f'{tag}-{arch}.txt'
        lines = path.read_text().splitlines()
        assert re.fullmatch(rf'{request} cl/{case} @{arch} \(job j[0-9]+ on {host}\): its items passed', lines[0])
        def record(name):
            marker = '    | '+name+' '
            data, = [json.loads(s[len(marker):]) for s in lines if s.startswith(marker)]
            return data
        if case == 'scope-probe':
            control, = record('ENTRY')
            assert control['entries'] == control['chains'] == 1
            print(arch, 'verified dispatch control', control, flush=True)
            continue
        dest = temp / 'repeat'
        subprocess.run([sys.executable, '-B', reader, path, '--packed', '--save', dest], check=True)
        expected = temp / 'scope'
        assert join['indexed'](dest.with_suffix('.tsv')) == join['indexed'](expected.with_suffix('.tsv'))
        assert perf['coverage'](dest, True) == perf['coverage'](expected, True)
        assert dest.with_suffix('.json').read_text() == expected.with_suffix('.json').read_text()
        assert record('SCOPE') == counts
        rows = record('DISPATCH')
        assert len(rows) == counts['plans'] == len({(r['unit'],r['id']) for r in rows})
        assert sum(r['chains'] for r in rows) == counts['runs']
        for row in rows:
            i = row['after']
            assert 0 <= i <= len(cases)
            assert 0 <= row['chains'] <= row['entries'] and row['continuations'] >= 0
            print(arch, 'plan', cases[i] if i < len(cases) else '(postlude)', row)
        for field in ('entries','continuations','chains'):
            print(arch, field, sum(row[field] for row in rows), flush=True)


for arch,host in [('x64','uu'),('arm64','bling')]:
    with TemporaryDirectory() as folder:
        counts,cases = verify(arch,host,Path(folder))
        if '--dispatch' in sys.argv:
            dispatch(arch,host,Path(folder),counts,cases)
