"""Join each requested proof to the actual log on its host, including cache hits."""
import json
from pathlib import Path

out = Path(__file__).resolve().parents[1]/'sources'
jobs, configs, trees = {}, set(), set()
for label, via, observed in [('first','run','first'), ('changed','run','other'), ('repeat','cache','other')]:
    record, = json.loads((out/f'02-{label}.json').read_text())
    view = record['view']
    assert view['verdict']=='pass'
    configs.add(view['config'])
    trees.add(view['tree'])
    jobs[label] = {}
    for row in record['ledger']:
        assert row['family']=='cl/proof-edit' and row['outcome']=='pass' and row['via']==via
        arch, job = row['arch'], row['job']
        assert arch not in jobs[label]
        jobs[label][arch] = job
        log = (out/f'02-{label}-{arch}.txt').read_text()
        assert f'-{job}/enforce' in log
        values = [line.split()[-1] for line in log.splitlines() if '| OBSERVED ' in line]
        assert values==[observed]
        print(label,view['id'],view['tree'],view['config'],arch,via,job,observed)
    assert set(jobs[label])=={'x64','arm64'}
assert len(configs)==1 and len(trees)==3
assert set(jobs['first'].values()).isdisjoint(jobs['changed'].values())
assert jobs['changed']==jobs['repeat']
