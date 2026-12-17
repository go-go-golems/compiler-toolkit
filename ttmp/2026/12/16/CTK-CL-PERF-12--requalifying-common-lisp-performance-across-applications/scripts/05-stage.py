"""Build the two isolated private packages with the existing PERF-07 installer."""
from pathlib import Path
from hashlib import sha256
import json
import runpy
import shutil

here = Path(__file__).resolve().parent
day = here.parents[1]
old = day/'CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts'
release = runpy.run_path(str(old/'22-revisions.py'))
projection = (here.parent/'sources/05-projection.tsv').read_text().splitlines()
base,candidate,overlay = [line.split('\t')[1] for line in projection[:3]]
revisions = {'original':base,'integrated':candidate}


def install(root,programs):
    raw = (here/'05-delta.json').read_bytes()
    assert sha256(raw).hexdigest()==overlay
    bundle = json.loads(raw)
    assert bundle['base']==base and bundle['candidate']==candidate
    paths = {}
    for variant in revisions:
        producer,manifest = release['stage'](root,variant,bundle['entries'])
        paths[variant] = dict(root=producer.parent,producer=producer,manifest=manifest)
        for program in programs:
            shutil.copyfile(program,producer.parent/program.name)
    assert paths['original']['manifest']!=paths['integrated']['manifest']
    return paths


def schedule(arms,trial):
    # Each arm occupies every position once. For an even number of arms,
    # adjacent differences cover every possible nonzero cyclic shift.
    size = len(arms)
    assert not size%2
    shifts = [0]+[((i+1)//2)*(1 if i%2 else -1) for i in range(1,size)]
    for rotation in range(size if trial=='measure' else 1):
        for pos,shift in enumerate(shifts):
            yield rotation,pos,arms[(shift+rotation)%size]
