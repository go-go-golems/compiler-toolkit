"""Prove the timing tables and count the lookup checks in the shadow replay."""
import json
from pathlib import Path
import runpy
import subprocess
import sys

scripts = Path(__file__).resolve().parent
src = scripts.parent / 'sources'
perf = scripts.parents[1] / 'CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts'
receipt = runpy.run_path(str(perf/'13-audit.py'))['receipt']
records = runpy.run_path(str(scripts/'04-audit.py'))['records']
inputs = set()
for suffix, prefix, reader in [('pools','06-','06-compare.py'),('repeat','06-repeat-','06-compare.py'),
                               ('storage','10-','10-storage.py')]:
    program = scripts.parent.name + '/scripts/' + reader
    raw = src/f'clgc01-{suffix}.jsonl'
    proof = receipt(raw,raw.with_suffix('.log'),program,[],src/(prefix+'workers.tsv'))
    pair = subprocess.check_output([sys.executable,'-B',scripts/reader,raw,'--pairs'])
    assert pair == (src/(prefix+'pairs.tsv')).read_bytes()
    build, *workers = [json.loads(line) for line in raw.read_text().splitlines()]
    inputs.add(build['source'])
    projected = next(row for row in workers if row['variant'].endswith('-names'))
    snapshot = projected['blocks'][0]['before']['preparation']['evidence']
    print('MEASURED',*proof[:11])
    print('IMAGE',build['image'],build['source'],snapshot)
assert len(inputs)==1

for arch in ['x64','arm64']:
    path = src/f'07-replay-{arch}.txt'
    raw = path.read_text()
    assert 'COLLISION wraparound' in raw
    image, cycles = records(path)
    assert image['source'] in inputs
    total = dict(checked=0, keptPrefix=0, cleared=0, inserted=0)
    for c in cycles:
        result = c['indexCheck']
        assert result['cleared'] == c['youngObjects'] and result['inserted'] == c['liveYoung']
        assert result['keptPrefix'] == c['oldObjects'] and result['checked'] == c['beforeObjects']
        for k in total:
            total[k] += result[k]
    print('INDEX',arch,len(cycles),total)
