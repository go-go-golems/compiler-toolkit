import assert from 'node:assert/strict';
import { test } from 'node:test';
import { frame, unframe } from '../src/world/artifact.ts';

test('portable artifacts preserve UTF-8 and escaped delimiters, including in a larger byte window', () => {
  const value = ['λ,β', ['💡"[', '\\', ']'], 4];
  const encoded = frame('test/1', value);
  const storage = new Uint8Array(encoded.length + 2);
  storage.set(encoded, 1);
  const bytes = storage.subarray(1, storage.length - 1);
  assert.deepEqual(unframe('test/1', bytes, { maxDepth: 2, maxItems: 6, maxBytes: encoded.length }), value);
  assert.throws(() => unframe('test/1', bytes, { maxDepth: 1 }), /nesting/);
  assert.throws(() => unframe('test/1', bytes, { maxItems: 5 }), /item limit/);
  assert.throws(() => unframe('test/1', bytes, { maxBytes: bytes.length - 1 }), /byte limit/);
  assert.throws(() => unframe('test/1', bytes, { maxDepth: NaN }), /limit/);
});

test('artifact version, size and checksum precede decoding', () => {
  const expected = 'test/1', frameBytes = frame(expected, [123456789]);
  const vector = frame(expected, 123456789);
  assert.equal(new DataView(vector.buffer).getUint32(expected.length + 1 + 4, true), 0xcbf43926);
  assert.throws(() => unframe('test/2', frameBytes), /format/);
  assert.throws(() => unframe(expected, frameBytes.slice(0, 1)), /truncated/);
  assert.throws(() => unframe(expected, frameBytes.slice(0, -1)), /length/);
  frameBytes[frameBytes.length-2] ^= 1;
  assert.throws(() => unframe(expected, frameBytes), /checksum/);
});
