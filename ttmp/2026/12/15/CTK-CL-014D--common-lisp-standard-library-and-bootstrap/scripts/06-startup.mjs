// Check program identity through Gate. Timing only via tools/bench/uu.sh.
import assert from 'node:assert/strict';
import { Heap, World, Session, printer } from '@go-go-golems/ctk-common-lisp';
import { KernelSession } from '../../../../../../apps/common-lisp/src/world/session.ts';
import { prepareLibrary } from '../../../../../../apps/common-lisp/src/world/library.ts';
import { sources } from '../../../../../../apps/common-lisp/src/world/library-sources.ts';

const commit = process.argv[2], probe = commit === '--probe';
const now = () => probe ? 0 : performance.now();
const sample = `(values (last '(one two three) 2) (subst 'a 'x '(x (x . b))) (ldiff '(1 2 3) nil))`;
const expected = ['(TWO THREE)', '(A (A . B))', '(1 2 3)'];

function run(kind, phase, round, stress = false) {
  const start = now();
  const h = new Heap({ stress, verify: stress });
  const world = new World(h);
  const s = kind === 'session' ? new Session(world) : new KernelSession(world);
  try {
    if (kind === 'source') prepareLibrary(s, sources);
    const ready = now();
    const initial = h.describe();
    const retained = phase === 'inspection' ? h.collect() : undefined;
    const before = now();
    const result = s.evaluate(kind === 'kernel' ? '(+ 1 2)' : sample, 'first-use.lisp');
    const done = now();
    const after = h.describe();
    const output = printer(world), packet = result.map(word => output.print(word));
    assert.deepEqual(packet, kind === 'kernel' ? ['3'] : expected);
    const record = {
      commit, kind, phase, round, stress, startMs: ready - start, callMs: done - before,
      capacity: initial.capacityWords, allocations: initial.allocations,
      collections: initial.collections, callerCollections: after.collections - initial.collections,
      callerCapacity: after.capacityWords, retained: retained?.usedWords, packet,
    };
    if (phase !== 'warmup') console.log(JSON.stringify(record));
  } finally { s.close(); }
}

// The first public session also prepares the source artifact. Other
// observations in this process reuse it. The bare kernel has no library.
run('session', 'cold', 0);
const order = ['kernel', 'source', 'session'];
for (const kind of order) run(kind, 'inspection', 0);
run('session', 'inspection', 0, true);
if (!probe) {
  const backwards = order.slice().reverse();
  for (const kind of backwards) run(kind, 'warmup', 0);
  // Two forward/reverse pairs as in CL-014A through CL-014C.
  for (const [i, cases] of [order, backwards, order, backwards].entries())
    for (const kind of cases) run(kind, 'timing', i);
}
