"""Run the smallest complete RT chapter in fresh processes. No full verdict."""
from collections import Counter
import json
from pathlib import Path
import runpy
import subprocess
import sys
from tempfile import TemporaryDirectory

scripts = Path(__file__).resolve().parent
compare = runpy.run_path(str(scripts / '02-compare.py'))
reference = compare['join']['reference'] / 'scripts'
indexed = compare['join']['indexed']
chapter = 'system-construction'
split = sys.argv.index('--')
registry, node = sys.argv[1:split], sys.argv[split+1:]


def project(log, stem):
    subprocess.run([sys.executable, reference / '03-ledger.py', '--packed', '--save', stem, log], check=True)
    return {n:(r['result'], r['reference']) for n,r in indexed(stem.with_suffix('.tsv')).items()
            if r['chapter'] == chapter}


subprocess.run([*node, scripts / '03-probe.mjs'], check=True)
with TemporaryDirectory() as temp:
    path = Path(temp)
    for mode in ['vm', 'native', 'stack']:
        cmd = [scripts / '01-stack.mjs'] if mode == 'stack' else [reference / '03-run.mjs', mode]
        log = path / 'output.log'
        stem = path / ('15-' + ('native' if mode == 'stack' else mode))
        with log.open('w') as stream:
            subprocess.run([*node, *cmd, chapter, *registry], stdout=stream, check=True)
        observed = project(log, stem)
        samples = compare['coverage'](stem, mode == 'stack')
        profile = stem.with_suffix('.txt').read_text().splitlines()[4].split()
        label = '15-' + profile[1] + '-' + profile[2]
        control = compare['controls']['r10231'] / (label + '.gate.txt')
        expected = project(control, path / 'baseline')
        assert list(observed.items()) == list(expected.items())
        omitted = {n for n,(status,_) in observed.items() if status == 'omitted'}
        assert omitted == {'LOAD-PATHNAME.1','LOAD-TRUENAME.1'} and len(observed)-len(omitted) == 75
        failures = lambda key: {n:text for n,text in json.loads(key.with_suffix('.json').read_text()).items() if n in expected}
        assert failures(stem) == failures(path / 'baseline')
        print('MATCH', mode, label, chapter, Counter(x[0] for x in observed.values()), flush=True)
        if samples:
            compare['stack_report'](path / 'stack.tsv', {label:samples})
            print('NESTED', [n for n,row in samples.items() if row[2]], flush=True)
