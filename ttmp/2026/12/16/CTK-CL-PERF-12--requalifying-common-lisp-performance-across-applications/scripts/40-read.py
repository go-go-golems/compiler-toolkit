"""Verify the staged-worker evidence and recompute per-process and paired tables."""
from argparse import ArgumentParser
import json
from pathlib import Path
import runpy
import subprocess

here = Path(__file__).resolve().parent
drive = runpy.run_path(str(here/'40-drive.py'))
previous = runpy.run_path(str(here.parents[1]/'CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/scripts/03-summary.py'))
comparisons = [('ordinary','base'),('multi','base'),('all','base'),('ordinary','multi'),('all','ordinary')]


def load(path):
    build,*rows = [json.loads(line) for line in path.read_text().splitlines()]
    # The VM may have adopted the result. Reconstruct each variant from
    # the exact tested input. The driver still checks its SHA-256.
    revision = 'e4389bd3d0ff966c28036df71f8a319fbb949745'
    source = subprocess.check_output(['git','show',revision+':'+drive['machine']],cwd=here)
    drive['verify'](build,rows,'measure',machine_source=source.decode())
    return rows


def diagnostic(arch, expected):
    group = 'boundary' if 'snapshot' in expected else 'check'
    path = here.parent/'sources'/f'40-{group}-{arch}.txt'
    lines = path.read_text().splitlines()
    assert lines[0].endswith('its items passed')
    def logged(key):
        prefix = '    | '+key+' '
        return [line[len(prefix):] for line in lines if line.startswith(prefix)]
    entries = [line.split(' ',1) for line in logged('CHECK')]
    assert len(entries)==len(expected)
    assert {name:json.loads(values) for name,values in entries} == expected
    assert len(logged('PACKETS')) == len(entries)
    assert len(set(logged('PACKETS'))) == 1
    if group == 'boundary':
        assert len(logged('ORDER')) == len(expected)
        for edge in logged('ORDER'):
            print(arch,'boundary',edge)
    work, = logged('WORK')
    image, = logged('IMAGE')
    print(arch,'observed',logged('PACKETS')[0],image)
    print(arch,'work',work)
    return json.loads(work)


def review(path):
    rows = load(path)
    print('Verified',len(rows),'timed workers and both staged-release probes')
    expected = {r['choice']:r['install'] for r in rows}
    x64,arm64 = [diagnostic(arch,expected) for arch in ('x64','arm64')]
    # Each host builds a separate image. Compare exact work only within
    # an image (done in drive.verify), and check control direction on both.
    for work in (x64,arm64):
        ops = work['REPORT']['ops']
        assert ops['vm/call'] > ops['vm/mvCall'] > 0
    print('All manifests matched between both architectures and the timing workers')
    print('Requests verified',sum(sum(b['verified'] for b in r['blocks']) for r in rows))
    print('Timed image',rows[0]['image'],'Node',rows[0]['ready']['version'],'commit',rows[0]['commit'])


if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('file',type=Path)
    parser.add_argument('--view',choices=['workers','pairs','review'],default='workers')
    args = parser.parse_args()
    if args.view == 'review':
        review(args.file)
    else:
        metrics = [previous['summarize'](row) for row in load(args.file)]
        if args.view == 'pairs':
            if any(m['choice']=='snapshot' for m in metrics):
                comparisons = [('all','base'),('multi','base'),('snapshot','base'),('snapshot','multi'),('snapshot','all')]
            previous['pairs'](metrics,comparisons)
        else:
            previous['prior']['display'](metrics,False)
