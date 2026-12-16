"""Use the CL017 workers and their packet protocol on identical ASDF image bytes.
One rotation per alternative puts each policy into each order position.
"""
import hashlib
import json
from pathlib import Path
import runpy
import sys
from tempfile import TemporaryDirectory

scripts = Path(__file__).resolve().parent
driver = runpy.run_path(str((scripts/'../../../15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/46-runs.py').resolve()))
Worker, stage, source = (driver[k] for k in ['Worker','stage','source'])
timed = driver['timed']
choices = ['vm','native','entry','functions','selected','application']


def cold(root, policy, rotation, pos, save):
    stage(root)
    worker = Worker(root,policy,'cold',rotation,pos)
    success = False
    try:
        worker.run('BOOT','bootstrap')
        worker.run('LOAD','cold',compiles=source,loads=source)
        worker.run('STEP','first',41)
        worker.run('STEP','second',42)
        success = True
    finally:
        worker.finish(save and success)


def checksum(root):
    return hashlib.sha256((root/'sample.core').read_bytes()).hexdigest()


def restored(root, policy, rotation, pos, digest):
    assert checksum(root)==digest
    worker = Worker(root,policy,'restore',rotation,pos)
    try:
        worker.run('STEP','first',43)
        worker.run('STEP','second',44)
        # Charge compilation of the independent batch driver once, before
        # starting its calibrated series. Its call advances the live counter.
        worker.run('1','driver',45)
        worker.series(45)
        # The first use of ASDF after resume can activate additional units.
        worker.run('LOAD','repeat')
    finally:
        worker.finish()
    assert checksum(root)==digest


if __name__ == '__main__':
    if timed or sys.argv[2]!='cold':
        with TemporaryDirectory(prefix='ctk-entry-image-') as directory:
            root = Path(directory)
            cold(root,'vm',-1,-1,True)
            digest = checksum(root)
            print(json.dumps({'phase':'image','digest':digest}),flush=True)
            for rotation in range(len(choices) if timed else 1):
                order = choices[rotation:]+choices[:rotation]
                if not timed and sys.argv[2]=='probe':
                    order = ['entry','application']
                for pos,policy in enumerate(order):
                    restored(root,policy,rotation,pos,digest)
    if timed or sys.argv[2]=='cold':
        for rotation in range(len(choices) if timed else 1):
            order = choices[rotation:]+choices[:rotation]
            for pos,policy in enumerate(order):
                with TemporaryDirectory(prefix='ctk-entry-cold-') as directory:
                    cold(Path(directory),policy,rotation,pos,False)
