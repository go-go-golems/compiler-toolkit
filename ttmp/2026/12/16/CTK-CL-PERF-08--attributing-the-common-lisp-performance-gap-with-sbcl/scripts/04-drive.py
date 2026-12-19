"""Isolated matched diagnostic. Protocol, answers, deployment and validation are shared."""
from pathlib import Path
import runpy
import sys

parent = Path(__file__).resolve().parent
runpy.run_path(str(parent/'01-drive.py'))['execute'](Path(sys.argv[1]),*sys.argv[2:],sample=True)
