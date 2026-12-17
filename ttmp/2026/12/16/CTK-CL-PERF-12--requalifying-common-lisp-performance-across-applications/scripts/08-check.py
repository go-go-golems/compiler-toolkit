"""Run each consumer with its own module state and the same private store."""
from pathlib import Path
from subprocess import run
import sys
from tempfile import TemporaryDirectory

worker=Path(__file__).with_name('08-composed.mjs')
with TemporaryDirectory(prefix='composed-lisp-') as work:
    (Path(work)/'products').mkdir(mode=0o700)
    for phase in ['produce','train','size','publish','hit','evict','rebuild']:
        run([*sys.argv[1:],worker,work,phase],check=True)
