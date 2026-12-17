"""Bind the two pilot tables and the independent relation closure to the saved jobs."""
from pathlib import Path
from subprocess import check_output
import runpy
import sys

here = Path(__file__).resolve().parent
src = here.parent/'sources'
day = here.parents[1]
prior = day/'CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts'
receipt = runpy.run_path(str(prior/'13-audit.py'))['receipt']
assert check_output([sys.executable,'-B',here/'02-answer.py'])==(src/'02-answers.json').read_bytes()
for kind in ['pilot','sweep']:
    raw = src/('clperf12-'+kind+'.jsonl')
    print(*receipt(raw,raw.with_suffix('.log'),str((here/'03-read.py').relative_to(day)),[],raw.with_suffix('.tsv')),sep='\t')
