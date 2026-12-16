// One sign limb, 44 zero limbs and the header occupy 46 words.
// At 44 free words the literal is legal, and delivery itself still fits.
import assert from 'node:assert/strict';
import { backends, charged, emit, withSession } from './session.mjs';

const free = 44;
const digits = 16 * free;
const literal = '#x1' + '0'.repeat(digits);
for (const backend of backends) {
  const maxWords = withSession(backend, {}, ({ s, heap, world, call, load }) => {
    s.platform().install(world.intern('STAMP'), 1, () => [world.nil]);
    load('04-reader.lisp');
    const [n] = call('READ-PROTECTED', heap.string(literal));
    assert.equal(heap.integerValue(n), 1n << BigInt(4 * digits));
    const before = charged(heap.describe());
    heap.integer(heap.integerValue(n));
    assert.equal(charged(heap.describe()) - before, free + 2);
    return heap.collect().capacityWords;
  });
  withSession(backend, { maxWords }, ({ s, heap, world, load, call, display }) => {
    assert.equal(s.describe().recoveryWords, free);
    let begin, owner, pad = true;
    s.platform().install(world.intern('STAMP'), 1, () => {
      if (!pad) return [world.nil];
      const room = maxWords - heap.collect().usedWords;
      owner = world.retain(heap.filled('vector', room - free - 1, world.nil));
      begin = heap.collect();
      heap.verify();
      return [world.nil];
    });
    load('04-reader.lisp');
    const before = s.describe().native.invocations;
    let result;
    try { result = call('READ-PROTECTED', heap.string(literal)); }
    finally { owner?.release(); }
    const words = charged(heap.describe()) - charged(begin);
    const invocations = s.describe().native.invocations - before;
    const packet = display(result);
    emit('LITERAL', { backend, digits, maxWords, used: begin.usedWords, words, invocations, packet });
    assert.equal(begin.usedWords, maxWords - free);
    assert.equal(invocations > 0, backend === 'native');
    assert.deepEqual(packet, ['STORAGE-CONDITION']);
    pad = false;
    assert.deepEqual(display(call('READ-PROTECTED', heap.string('#xQ'))), ['READER-ERROR']);
    const [n] = call('READ-PROTECTED', heap.string(literal));
    assert.equal(heap.integerValue(n), 1n << BigInt(4 * digits));
  });
}
