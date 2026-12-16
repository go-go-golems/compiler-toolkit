import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileForm } from '../src/world/resolve.ts';
import { World } from '../src/world/world.ts';
import { reader } from '../src/world/reader.ts';
import { decodeCore, encodeCore, mapCore } from '../src/world/core-wire.ts';
import { frame, frameHeader, headerLength, unframe } from '../src/world/artifact.ts';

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
  const header = vector.subarray(0, headerLength(expected));
  assert.equal(frameHeader(expected, header).total, vector.length);
  assert.throws(() => frameHeader(expected, header, vector.length - 1), /byte limit/);
  assert.equal(new DataView(vector.buffer).getUint32(expected.length + 1 + 4, true), 0xcbf43926);
  assert.throws(() => unframe('test/2', frameBytes), /format/);
  assert.throws(() => unframe(expected, frameBytes.slice(0, 1)), /truncated/);
  assert.throws(() => unframe(expected, frameBytes.slice(0, -1)), /length/);
  frameBytes[frameBytes.length-2] ^= 1;
  assert.throws(() => unframe(expected, frameBytes), /checksum/);
});

function closure() {
  const w = new World();
  const r = reader(w, `(let ((x 1)) (lambda (&key (k 2 provided))
    (setq x (+ x k)) (setq *last* x) (values x provided)))`);
  try { return compileForm(w, r.read()!); }
  finally { r.close(); }
}

test('Core reference relocation covers keywords, globals and lexical SET targets independently', () => {
  const core = closure();
  const words: bigint[] = [];
  const encoded = encodeCore(core, word => words.push(word) - 1);
  const before = JSON.stringify(encoded);
  const copy = decodeCore(JSON.parse(before), i => words[i] + 10n);
  assert.deepEqual(mapCore(core, word => word), core);
  assert.deepEqual(encodeCore(copy, Number), encodeCore(mapCore(core, word => word + 10n), Number));
  assert.equal(copy.bindings[0].name, core.bindings[0].name + 10n);
  assert.deepEqual(copy.lambdas[1].captures, [0]);
  copy.lambdas[1].captures.pop();
  assert.deepEqual(core.lambdas[1].captures, [0]);
  const body = copy.lambdas[1].body;
  assert(body.tag === 'seq');
  const [local, global] = body.forms;
  assert(local.tag === 'set' && local.target === 0);
  assert(global.tag === 'set' && typeof global.target === 'bigint');
});

test('Core rejects unknown records, invalid slots and a stale closure before lowering', () => {
  const core = closure();
  const wire = () => JSON.stringify(encodeCore(core, () => 0));
  const read = (json: string) => decodeCore(JSON.parse(json), () => 1n);
  assert.throws(() => read(wire().replace('"let"', '"constructor"')), /unknown Core expression/);
  assert.throws(() => read(wire().replace('["local",0]', '["local",-1]')), /index/);
  assert.throws(() => read(wire().replace('["local",0]', '["local",42]')), /scope/);
  assert.throws(() => read(wire().replace('["global",0]', '["global",0,1]')), /target/);
  core.lambdas[1].captures.pop();
  assert.throws(() => read(wire()), /stale capture/);
});
