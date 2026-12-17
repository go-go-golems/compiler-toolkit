"""Project the historical installation into a temporary Gate input, never a shipped copy."""
import argparse
from hashlib import sha256
from pathlib import Path
from subprocess import check_output
import json
import os
import runpy

here = Path(__file__).resolve().parent
os.chdir(here.parents[5])  # Git paths in PERF-07's difference() are repository-relative.
previous = here.parents[1]/'CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts'
prep = runpy.run_path(str(previous/'22-prepare.py'))
base = prep['candidate']
candidate = 'e4389bd3d0ff966c28036df71f8a319fbb949745'
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--calls',action='store_true',help='compare the integrated compiler with the final packet copy')
parser.add_argument('--materialize',action='store_true',help='also create the temporary Gate input in this worktree')
args = parser.parse_args()
if args.calls:
    base,candidate = candidate,'465f8558c5c266fe452281875a7eb25a3bad2563'
# These unchanged inputs also participate in the isolated staging manifest.
extra = ['LICENSE','apps/common-lisp/docs/install.md','apps/common-lisp/examples/counter.lisp']
assert not check_output(['git','diff','--name-only',base,candidate,'--',*extra])
assert not check_output(['git','diff','--name-only',candidate,'--',*extra])
entries = prep['difference'](base,candidate)
assert entries
if args.calls:
    assert list(entries)==['apps/common-lisp/src/world/machine.ts']
payload = json.dumps(dict(base=base,candidate=candidate,entries=entries),sort_keys=True).encode()
identity = sha256(payload).hexdigest()
print('base',base,sep='\t')
print('integrated',candidate,sep='\t')
print('overlay',identity,sep='\t')
for name, row in sorted(entries.items()):
    old = row['original']
    print(name,sha256(old.encode()).hexdigest() if old is not None else '-',row['candidate'],sep='\t')
if args.materialize:
    # Run inside an otherwise clean test-only worktree. The executor has no Git checkout.
    with (here/'05-delta.json').open('xb') as f:
        f.write(payload)
