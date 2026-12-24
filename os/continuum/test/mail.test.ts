import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accountProgram, Mailbox } from '../src/index.ts';

test('rolling back one delivery restores the image and the input', async () => {
  const m = new Mailbox(':memory:');
  try {
    m.start(await accountProgram(), 'sum');
    assert.equal(m.advance(), false);
    m.enqueue('a', 7);
    m.enqueue('b', 5);
    m.advance();
    const before = m.inspect();
    assert.equal(before.waiting, 2);
    assert.throws(() => m.advance(() => { throw Error('interrupted'); }), /interrupted/);
    assert.deepEqual(m.inspect(), before);
    m.advance();
    assert.deepEqual(m.inspect().consumed, ['a', 'b']);
    assert.equal(m.inspect().result, 12);
    assert.equal(m.advance(), false);
  } finally { m.close(); }
});
test('identifiers remain reserved after delivery', async () => {
  const m = new Mailbox(':memory:');
  try {
    m.start(await accountProgram(), 'sum');
    m.enqueue('first', -1);
    m.advance();
    assert.equal(m.enqueue('first', -1), false);
    assert.throws(() => m.enqueue('first', 2), /another payment/);
    m.enqueue('second', 1);
    m.advance();
    assert.equal(m.inspect().result, 0);
  } finally { m.close(); }
});
