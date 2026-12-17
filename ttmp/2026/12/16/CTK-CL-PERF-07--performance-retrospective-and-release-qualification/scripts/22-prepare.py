"""Materialize only the changed inputs for a temporary Gate comparison.

Run in a dedicated checkout of this ticket. Nothing from the older compiler
is needed in the deliverable. Git is not needed on either executor.
"""
from hashlib import sha256
from pathlib import Path
import json
from subprocess import check_output

base = 'ab414dc29dd35fdb3b87dec569b4932c26272518'
candidate = 'e544e74901ab2017a9bd5227f1cbe05d695703b6'
here = Path(__file__).resolve().parent
workspaces = ['apps/common-lisp', 'packages/run', 'packages/mid',
              'packages/backend', 'packages/toolkit', 'packages/rv32']
sources = [stem + '/' + item for stem in workspaces for item in ('src', 'package.json')]
sources += ['package.json', 'package-lock.json','apps/common-lisp/lib','apps/common-lisp/scripts']


def difference(base, candidate):
    assert not check_output(['git','diff','--name-only',candidate,'--',*sources])
    changes = check_output(['git','diff','--no-renames','--name-status',candidate,base,'--',*sources])
    entries = {}
    for row in changes.decode().splitlines():
        kind, source = row.split('\t')
        assert source.startswith(('apps/common-lisp/src/','packages/run/src/')) or source == 'apps/common-lisp/package.json'
        assert kind in ('M','D')
        entries[source] = {
            'candidate': sha256(Path(source).read_bytes()).hexdigest(),
            'original': check_output(['git','show',base+':'+source]).decode() if kind == 'M' else None,
        }
    return entries


if __name__ == '__main__':
    entries = difference(base, candidate)
    assert 'apps/common-lisp/src/world/heap.ts' in entries
    data = json.dumps(dict(base=base, candidate=candidate, entries=entries), sort_keys=True).encode()
    print('revision inputs', len(entries), sha256(data).hexdigest())
    with (here/'22-sources.json').open('xb') as out:
        out.write(data)
