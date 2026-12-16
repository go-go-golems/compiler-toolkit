import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LispFault } from '../src/world/faults.ts';
import { list } from '../src/world/list.ts';
import { FileCursor, fileLayout, type ByteFile } from '../src/world/stream-file.ts';
import { World } from '../src/world/world.ts';

function fixture(source: Uint8Array, blockSize: number, binary?: string, bits?: bigint) {
  const w = new World(), h = w.heap;
  const stream = h.allocate('record', [w.cl('FILE-STREAM')]);
  const buffer = source.slice();
  const handle: ByteFile = {
    blockSize,
    read(at, target) {
      const part = buffer.subarray(at, at + target.length);
      target.set(part);
      return part.length;
    },
    write(at, bytes) { buffer.set(bytes, at); },
    size() { return buffer.length; },
    finish() {}, close() {},
  };
  const layout = fileLayout(w, binary && bits ? list(h, [w.cl(binary), h.integer(bits)]) : undefined);
  const f = new FileCursor(stream, { ...layout, handle, input: true, output: true, append: false,
    path: w.nil, truename: w.nil });
  return { f, w, h, buffer, stream };
}

test('each UTF-8 width and every split in a short block leave the logical byte position exact', () => {
  const text = 'Aµβ\uFEFF水😀Z';
  const data = new TextEncoder().encode(text);
  for (let block = 1; block <= data.length; block++) {
    const { f, w } = fixture(data, block);
    let offset = 0;
    for (const c of text) {
      assert.equal(f.read(false), c);
      assert.equal(f.position(), offset);
      assert.equal(f.read(true), c);
      f.unread();
      assert.equal(f.position(), offset);
      assert.equal(f.read(true), c);
      offset += new TextEncoder().encode(c).length;
      assert.equal(f.position(), offset);
    }
    assert.equal(f.read(false), undefined);
    assert.equal(f.read(true), undefined);
    assert.equal(f.seek(0), true);
    assert.equal(f.read(false), 'A');
    f.write(w, 'Q');
    f.seek(0);
    assert.equal(f.read(true), 'Q');
  }
});

test('short binary and ill-formed Unicode reads name the actual file stream', () => {
  const inputs = [[0x80], [0xf5, 0x80, 0x80, 0x80], [0xed, 0xa0, 0x80], [0xf0, 0x91], [0xc2, 0x20]];
  for (const bytes of inputs) {
    const { f, stream } = fixture(new Uint8Array(bytes), 1);
    assert.throws(() => f.read(true), (e: unknown) =>
      e instanceof LispFault && e.type === 'STREAM-ERROR' && e.fields.STREAM === stream);
  }
  const { f } = fixture(new Uint8Array([7]), 1, 'SIGNED-BYTE', 16n);
  assert.throws(() => f.read(true), /incomplete file element/);
});

test('big-endian byte intervals include both endpoints, positions count elements, no floating conversion', () => {
  for (const type of ['SIGNED-BYTE', 'UNSIGNED-BYTE']) {
    for (const bits of [1n, 8n, 12n, 24n, 64n, 129n]) {
      const signed = type === 'SIGNED-BYTE', bytes = Number((bits + 7n) / 8n), size = bytes * 8;
      const low = signed ? -(1n << BigInt(size - 1)) : 0n;
      const high = signed ? ~low : (1n << BigInt(size)) - 1n;
      const { f, w, buffer } = fixture(new Uint8Array(2 * bytes), 1, type, bits);
      assert.equal(f.file.bytes, bytes);
      assert.equal(f.length(), 2);
      assert.throws(() => f.write(w, low - 1n), /outside/);
      assert.throws(() => f.write(w, high + 1n), /outside/);
      f.write(w, low);
      assert.equal(f.position(), 1);
      f.write(w, high);
      assert.equal(f.position(), 2);
      assert.equal(buffer[0], signed ? 128 : 0);
      assert.equal(buffer[bytes], signed ? 127 : 255);
      f.seek(0);
      assert.equal(f.read(true), low);
      assert.equal(f.read(true), high);
      assert.equal(f.read(true), undefined);
    }
  }
});

test('integer intervals, unions, named byte formats and a symbolic width select actual representations', () => {
  const w = new World(), h = w.heap;
  const interval = (lo: number, hi: number) => list(h, [w.cl('INTEGER'), h.integer(BigInt(lo)), h.integer(BigInt(hi))]);
  const range = fileLayout(w, interval(0, 256));
  assert.equal(range.bytes, 2);
  assert(!range.signed);
  const either = h.scope(keep => fileLayout(w, list(h, [w.cl('OR'), keep(interval(-1, 0)), interval(65535, 65536)])));
  assert.equal(either.bytes, 3);
  assert(either.signed);
  assert.equal(fileLayout(w, w.cl('SIGNED-BYTE')).bytes, 1);
  assert.equal(fileLayout(w, w.cl('BASE-CHAR')).bytes, 0);
  assert.throws(() => fileLayout(w, list(h, [w.cl('UNSIGNED-BYTE'), h.integer(1n << 101n)])), /capacity/);
  assert.throws(() => fileLayout(w, w.cl('INTEGER')), /finite/);
});
