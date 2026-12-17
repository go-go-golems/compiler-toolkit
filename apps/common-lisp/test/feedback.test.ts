import assert from 'node:assert/strict';
import { test } from 'node:test';
import { feedback } from '@go-go-golems/ctk-common-lisp/node-feedback';
import { Session, native, onEntry, onInstall, restore, type ProgramEntry } from '../src/index.ts';
import { frame } from '../src/world/artifact.ts';
import { web } from './native-web.ts';

function fixture() {
  const s = new Session();
  try {
    // Two programs with identical source coordinates, then two functions sharing a pool.
    s.evaluate('(defun alfa (x) (+ x 1))', 'pair.lisp');
    s.evaluate('(defun beta (x) (+ x 2))', 'pair.lisp');
    s.evaluate('(let ((x 0)) (defun bump () (incf x)) (defun peek () (values x (beta x))))', 'state.lisp');
    const image = s.image();
    return { bytes: image.entry('COMMON-LISP-USER', 'PEEK').save(),
      other: image.entry('COMMON-LISP-USER', 'BUMP').save() };
  } finally { s.close(); }
}
const { bytes, other } = fixture();

test('train per verified program and lambda, replay only that image and retain live counters', () => {
  const input = Buffer.from(bytes);
  const image = feedback(input);
  input.fill(0);
  const seen = image.programs();
  const events: ProgramEntry[] = [];
  const train = onEntry(native(web)).when(e => {
    if (e.file === 'state.lisp' || e.file === 'pair.lisp') {
      events.push(e);
      image.record(e);
    }
    return false;
  });
  assert.equal(seen.describe().length, 0);
  const trained = image.restore(s => s.use(train));
  try {
    const w = trained.world, h = w.heap;
    assert.deepEqual(trained.call(w.intern('BUMP')), [h.integer(1n)]);
    const first = events[0];
    assert(first.program);
    const state = seen.get(first.program);
    const functions = state.functions();
    const bump = functions.get(String(first.id));
    const snapshot = state.describe();
    assert.equal(Reflect.set(state, 'calls', 999), false);
    assert.equal(Reflect.set(bump, 'file', 'other.lisp'), false);
    assert.equal(bump.calls, 1);
    assert.deepEqual(trained.start(), [h.integer(1n), h.integer(3n)]);
    assert.deepEqual(trained.call(w.intern('BUMP')), [h.integer(2n)]);
    assert.deepEqual(trained.start(), [h.integer(2n), h.integer(4n)]);
    assert.equal(state.calls, 4);
    assert.equal(snapshot.calls, 1);
    assert.equal(bump.calls, 2);
    assert.deepEqual(functions.map(f => f.calls), [2, 2]);
    assert.deepEqual(events.filter(e => e.file === 'state.lisp').map(e => e.calls), [1, 2, 3, 4]);
    assert.equal(trained.describe().native.linked, 0);
    assert.equal(image.describe().calls, 6);
    assert.equal(image.describe().programs, 2);
    assert.equal(seen.get(events[2].program!).calls, 2);
    // Subsequent source loads have no image membership, even at the same coordinates.
    trained.evaluate('(defun beta (x) (+ x 5))', 'pair.lisp');
    assert.deepEqual(trained.call(w.intern('BETA'), h.integer(3n)), [h.integer(8n)]);
    assert.equal(events[events.length - 1].program, undefined);
    assert.equal(image.describe().calls, 6);
  } finally { trained.close(); }

  const saved = image.save();
  const previous = feedback(bytes, saved).doc(({ params }) => ({ summary: 'offers ' + params.calls }));
  assert.equal(previous.help().summary, 'offers 6');
  assert.deepEqual(previous.programs().describe(), seen.describe());
  const pair = previous.programs().filter(p => p.functions().every(f => f.file === 'pair.lisp'));
  const keys: string[] = [];
  const policy = onInstall(native(web)).when(unit => {
    if (unit.file === 'pair.lisp' && unit.program) keys.push(unit.program);
    return unit.program !== undefined && pair.has(unit.program);
  });
  const app = previous.restore(s => s.use(policy));
  try {
    assert.equal(keys.length, 2);
    assert.notEqual(keys[0], keys[1]);
    assert(!pair.has(keys[0]) && pair.has(keys[1]));
    assert.equal(app.describe().native.linked, 1);
    assert.deepEqual(app.start(), [0n, app.world.heap.integer(2n)]);
  } finally { app.close(); }
  assert.throws(() => feedback(other, saved), /different image/);
  for (const s of [feedback(other).restore(s => s.use(policy)), restore(bytes, s => s.use(policy))]) {
    try { assert.equal(s.describe().native.linked, 0); }
    finally { s.close(); }
  }
});

test('bounded feedback decoding checks framing, membership, counts and positions', () => {
  const image = feedback(bytes);
  const stamp = image.describe().image;
  const pack = (programs: unknown) => frame('CTK-CL-FEEDBACK/1', [stamp, programs]);
  const sample = [1, ['pair.lisp', 0, 7, 1]];
  const group = [0, [sample]];
  const saved = pack([group]);
  assert.throws(() => feedback(bytes, saved.subarray(0, saved.length - 1)), /length/);
  const corrupt = saved.slice();
  corrupt[corrupt.length - 1] ^= 1;
  assert.throws(() => feedback(bytes, corrupt), /checksum/);
  assert.throws(() => feedback(bytes, bytes), /artifact format/);
  assert.throws(() => feedback(bytes, saved, { maxBytes: bytes.length - 1 }), /byte limit/);
  assert.throws(() => feedback(bytes, saved, { maxItems: 1 }), /item limit/);
  assert.throws(() => feedback(bytes, saved, { maxDepth: 1 }), /limit/);
  assert.throws(() => feedback(bytes, pack([group, group])), /duplicate key/);
  assert.throws(() => feedback(bytes, pack([[0, [sample, sample]]])), /duplicate key/);
  assert.throws(() => feedback(bytes, pack([[0, []]])), /empty program/);
  const invalid = (row: unknown) => () => feedback(bytes, pack([[0, [sample, [2, row]]]]));
  assert.throws(invalid(['x', 3, 1, 1]), /invalid observation/);
  assert.throws(invalid(['x', 1, 3, 0]), /invalid observation/);
  assert.throws(invalid(['x', 1, 3, Number.MAX_SAFE_INTEGER]), /overflow/);
  assert.throws(invalid(['x', 1, 3, 1.5]), /invalid wire index/);
  assert.throws(() => image.record({ file: 'x', start: 0, end: 0, id: 0, calls: 1,
    program: feedback(other).describe().image + ':0' }), /different image/);
});
