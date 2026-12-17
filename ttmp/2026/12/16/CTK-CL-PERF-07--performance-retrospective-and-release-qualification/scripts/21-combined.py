"""Build once, then verify grouped native products in independent receivers."""
from pathlib import Path
from shutil import copytree
from subprocess import run
import sys
from tempfile import TemporaryDirectory

scripts = Path(__file__).resolve().parent
samples = scripts.parents[1] / 'CTK-CL-PERF-06--persistent-native-code-and-fast-lisp-application-startup/scripts/02-sample'
with TemporaryDirectory(prefix='cl-composition-') as tmp:
    base = Path(tmp)
    copytree(Path(sys.argv[1]) / 'cl-asdf', base / 'system/cl-asdf')
    copytree(samples, base / 'system/sample')
    (base / 'products').mkdir(mode=0o700)
    # Identical image and native deployment identity for both scanner choices.
    # A changed identity must miss even when its requested program is unchanged.
    for step in ('produce', 'cold', 'warm', 'scanner', 'upgrade'):
        run(['node', '--conditions=ctk-source', '--stack-size=4000',
             str(scripts/'21-combined.mjs'), tmp, step], check=True)
