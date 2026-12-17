"""Prepare the paired worker for Gate. The historical source only lives through this request."""
from hashlib import sha256
from pathlib import Path
import subprocess

scripts = Path(__file__).resolve().parent
raw = subprocess.check_output(['git','show','9b64a50:apps/common-lisp/src/world/heap.ts'])
assert sha256(raw).hexdigest()=='e65a1eb033112a9eb742e3f85683d46d3b32ba41463aa7905d5b7bc71ee1b1ee'
control = raw.decode().replace("'./real.ts'", "'../../../../../../apps/common-lisp/src/world/real.ts'")
source = (scripts/'01-workload.mjs').read_text()
for a,b in [
    ('{ Heap, Session, native }', '{ World, Session, native }'),
    ('const timed =', """const variant = process.argv[7];
assert(variant === 'control' || variant === 'candidate');
const { Heap } = variant === 'control' ? await import('./06-control.ts') : await import('@go-go-golems/ctk-common-lisp');
const timed ="""),
    ('label, order, source,', 'label, order, source, variant,'),
    ('const s = new Session()', 'const s = new Session(new World(new Heap()))'),
]:
    assert source.count(a) == 1
    source = source.replace(a,b)
for path,body in [('06-control.ts',control), ('06-compare.mjs',source)]:
    with (scripts/path).open('x') as f:
        f.write(body)
    print(path,sha256(body.encode()).hexdigest())
