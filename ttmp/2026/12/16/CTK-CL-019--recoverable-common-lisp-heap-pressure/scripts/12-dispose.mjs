import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { Heap, Session, World, restore } from '@go-go-golems/ctk-common-lisp';

// Keep the timing experiment's startup capacity and finite ceiling. The
// failing request asks for the entire arena and therefore cannot fit.
const initialWords = 16384, maxWords = 2 * initialWords;

function check(image) {
  const heap = new Heap({ initialWords, maxWords, verify: true });
  const world = new World(heap);
  const session = image ? restore(image, undefined, undefined, world) : new Session(world);
  const closeFailure = Error('disposer requested failure');
  let closing = false, visits = 0;
  const snapshots = [];
  try {
    if (!image) session.evaluate(`
      (defun exhaust (n)
        (handler-case (make-array n)
          (storage-condition (condition) condition)))`);
    const bytes = image ? undefined : session.image().save();
    const [condition] = session.call(world.intern('EXHAUST'), heap.integer(BigInt(maxWords)));
    const checkAlive = where => {
      const { usedWords } = heap.collect();
      heap.verify();
      assert.equal(heap.imageLiveness()(condition), false);
      assert.equal(world.types.of(condition), world.cl('STORAGE-CONDITION'));
      snapshots.push({ where, usedWords });
    };
    const resource = world.intern('OWN-FOR-CLOSE');
    session.platform().install(resource, 0, (_, call) => [call.own(() => {
      ++visits;
      assert.ok(closing);
      assert.throws(() => session.call(resource), /session is closed/);
      checkAlive('inside-disposer');
      throw closeFailure;
    }, null)]);
    // The new result packet has no condition. No application global
    // refers to it. A host local does not count as a Lisp root.
    session.call(resource);
    checkAlive('idle-with-replacement-packet');
    closing = true;
    assert.throws(() => session.close(), error => error === closeFailure);
    assert.equal(visits, 1);
    assert.equal(session.describe().recoveryWords, 0);
    const { usedWords } = heap.collect();
    heap.verify();
    assert.equal(heap.alive(condition), false);
    snapshots.push({ where: 'after-close', usedWords });
    console.log(JSON.stringify({ arch: process.arch, checks: tk.checks(), restored: !!image, visits, snapshots }));
    return bytes;
  } finally {
    if (!closing) session.close();
  }
}

check(check());
