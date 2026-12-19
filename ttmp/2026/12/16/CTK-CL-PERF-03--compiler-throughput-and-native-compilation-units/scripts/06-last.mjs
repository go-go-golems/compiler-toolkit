// Retain exactly one superseded function. There is no timing in this check.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Session, native, restore, onInstall } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow } from '@go-go-golems/ctk-run/window';

const source = new Session();
let saved;
try {
  source.evaluate(readFileSync(process.argv[2], 'utf8'), 'application.lisp');
  saved = source.image().save();
} finally { source.close(); }

for (const choice of ['group', 'separate']) {
  const plan = onInstall(native(nativeWindow)).when(unit => unit.file === 'application.lisp');
  if (choice === 'group') plan.groupBy(unit => unit.file);
  const s = restore(saved, receiver => receiver.use(plan));
  try {
    const h = s.world.heap;
    const old = s.world.symbol(s.world.intern('AFFINE-NORM')).function.get();
    const drop = h.roots(() => [old]);
    const initial = s.describe().native;
    assert.equal(initial.linked, choice === 'group' ? 1 : 8);
    s.use().evaluate('(defun affine-norm (x y) 7)');
    for (const name of ['INLINE', 'NUMERIC', 'TRIANGULAR', 'SIMPLEX', 'RASTER', 'PROMOTE', 'STORE']) {
      s.evaluate('(defun ' + name + '-batch (n) n)');
    }
    h.collect();
    const retained = s.describe().native;
    assert.equal(retained.linked - retained.released, 1);
    assert.equal(retained.liveBytes === initial.bytes, choice === 'group');
    assert.deepEqual(s.call(old, h.integer(1n), h.integer(2n)), [h.integer(5n)]);
    assert.deepEqual(s.call(s.world.intern('AFFINE-NORM'), h.integer(1n), h.integer(2n)), [h.integer(7n)]);
    drop();
    h.collect();
    const final = s.describe().native;
    assert.equal(final.liveBytes, 0);
    assert.equal(final.released, final.linked);
    console.log(choice, 'bytes with all / one / no closures', initial.bytes, retained.liveBytes, final.liveBytes);
  } finally { s.close(); }
}
