import assert from 'node:assert/strict';
import test from 'node:test';
import { arity, ConstantWriter, Constants, Reader, readClass, Writer, writeClass } from '../src/classfile.ts';

test('constant indices, signed ints, modified UTF-8 and method references', () => {
  const cp = new ConstantWriter(), data = new Writer();
  const text = cp.text('zero\0 ✈ 🚁');
  const number = cp.integer(-2147483648);
  assert.equal(cp.integer(-2147483648), number);
  const ref = cp.method('pkg/F', 'f', '(II)I');
  cp.write(data);
  const reader = new Reader(new Uint8Array(data.bytes));
  const pool = new Constants(reader);
  assert.equal(pool.text(text), 'zero\0 ✈ 🚁');
  assert.equal(pool.integer(number), -2147483648);
  assert.deepEqual(pool.method(ref), { owner: 'pkg/F', name: 'f', descriptor: '(II)I' });
  assert.throws(() => pool.integer(text), /expected JVM constant tag/);
  reader.done();
});

test('read method bounds and reject truncated attributes', () => {
  const method = { name: 'identity', descriptor: '(I)I', isPublic: true, maxStack: 1, maxLocals: 1,
    code: new Uint8Array([0x1a, 0xac]), stackMaps: new Writer().u2(0) };
  const bytes = writeClass('Example', new ConstantWriter(), [method]);
  const f = readClass(bytes);
  assert.equal(f.name, 'Example');
  assert.equal(f.methods[0].maxLocals, 1);
  assert.equal(f.methods[0].code.length, 2);
  for (let end = 0; end < bytes.length; end++)
    assert.throws(() => readClass(bytes.subarray(0, end)), /truncated/);
});

test('static descriptors obey the JVM parameter limit', () => {
  assert.equal(arity('()I'), 0);
  assert.equal(arity('(' + 'I'.repeat(255) + ')I'), 255);
  for (const d of ['(I)V', '(J)I', '(' + 'I'.repeat(256) + ')I']) assert.throws(() => arity(d), /signature/);
});
