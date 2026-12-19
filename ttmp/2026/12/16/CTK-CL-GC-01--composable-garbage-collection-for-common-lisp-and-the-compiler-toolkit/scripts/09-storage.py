"""Use the same VM harness to separate representation choices on one image."""
from pathlib import Path
import runpy
import sys

here = Path(__file__).resolve().parent
study = runpy.run_path(str(here/'05-drive.py'))
heap = study['heap']
arms = dict(zip(heap['baseline']['engines'], ('js','js-list','js-names','js-packed')))


if __name__ == '__main__':
    rows = heap['run'](Path(sys.argv[1]), *sys.argv[2:], arms=arms, worker=here/'05-pools.mjs')
    study['verify'](rows,arms)
