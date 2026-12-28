import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { compiler, kernel, demo, readSpirv, allocate, optimize, dispatch } from '../src/index.ts';
import type { Body } from '../src/index.ts';
import { execute } from './decode.ts';

const input = Uint32Array.from(
  { length: 40 },
  (_, i) => [0, 1, 0xffffffff, 0x80000000, 65535, 65536][i] ?? Math.imul(i, 0x9e3779b9),
);
function compare(body: Body, reference: (x: number, i: number) => number) {
  const c = compiler(kernel(body));
  const expected = input.map(reference);
  for (const m of [c.get('scalar'), c.get('optimized'), c.get('selected'), readSpirv(c.get('spirv'))])
    assert.deepEqual(
      input.map((x, i) => m.run('main', [i, x])),
      expected,
    );
  assert.deepEqual(execute(c.get('xelp'), input), expected);
  const lanes = c.get('xelpLanes');
  assert.deepEqual(execute(lanes.code, input, lanes.curbe), expected);
}

test('Xe-LP arithmetic and portable round trip across five workgroups', () => {
  compare(demo, (x, i) => (Math.imul(x, 3) + i) ^ 0xa5a5a5a5);
  for (const k of [3, 65537, 0x80000001])
    compare((b, _, x) => b.mul(b.const(k), x), (x) => Math.imul(x, k));
  compare(
    (b, i, x) => b.mul(x, b.add(x, i)),
    (x, i) => Math.imul(x, x + i),
  );
  compare(
    (b, i, x) => b.add(b.mul(x, b.const(0xffffffff)), i),
    (x, i) => i - x,
  );
  compare(
    (b, i, x) => b.or(b.shr(x, b.const(31)), b.and(b.shl(x, b.const(2)), i)),
    (x, i) => (x >>> 31) | ((x << 2) & i),
  );
  compare(
    (b, _, x) => b.mul(x, b.const(0x80000000)),
    (x) => x << 31,
  );
  compare(
    (_, i) => i,
    (_, i) => i,
  );
  compare(
    (_, __, x) => x,
    (x) => x,
  );
  compare(
    (b) => b.const(0xffffffff),
    () => 0xffffffff,
  );
});

test('Xe-LP seeded expression DAGs keep both halves of a product and repeated operands', () => {
  let seed = 0xcea512;
  const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
  for (let t = 0; t < 36; t++) {
    const rows = Array.from({ length: 18 }, (_, j) => ({ op: next() % 5, y: next() % (j + 2), k: next() }));
    const ops = ['add', 'mul', 'xor', 'and', 'or'] as const;
    const body: Body = (b, i, x) => {
      const vs = [i, x];
      for (const { op, y, k } of rows) vs.push(b[ops[op]](vs[vs.length - 1], b.xor(vs[y], b.const(k))));
      return vs[vs.length - 1];
    };
    compare(body, (x, i) => {
      const vs = [BigInt(i), BigInt(x)];
      for (const { op, y, k } of rows) {
        const a = vs[vs.length - 1],
          z = vs[y] ^ BigInt(k);
        vs.push(BigInt.asUintN(32, [a + z, a * z, a ^ z, a & z, a | z][op]));
      }
      return Number(vs[vs.length - 1]);
    });
  }
});

test('Xe-LP pressure fails before emitting a conflicting GRF assignment', () => {
  const c = compiler(kernel(demo));
  assert.throws(() => allocate(c.get('selected'), 1), /budget exhausted/);
  const p = c.get('allocated');
  for (const v of p.order) for (const a of v.args) assert.notEqual(p.physical.get(a), p.physical.get(v));
});

test('Xe-LP descriptor and walker carry aligned state and the requested geometry', () => {
  const d = dispatch(24, 2 ** 32 + 64, 96, 128);
  const read = (a: Uint8Array, i: number) => new DataView(a.buffer, a.byteOffset).getUint32(i * 4, true);
  assert.equal(read(d.descriptor, 0) + read(d.descriptor, 1) * 2 ** 32, 2 ** 32 + 64);
  assert.equal(read(d.descriptor, 4) & 0xffe0, 96);
  const lanes = compiler(kernel(demo)).get('xelpLanes');
  assert.equal(read(d.descriptor, 7), 0);
  assert.equal(read(lanes.dispatch(24, 2 ** 32 + 64, 96, 128).descriptor, 7), 1);
  assert.deepEqual(
    Array.from({ length: 8 }, (_, i) => read(lanes.curbe, i)),
    [0, 1, 2, 3, 4, 5, 6, 7],
  );
  assert.throws(() => execute(lanes.code, input), /uninitialized/);
  assert.equal(read(d.load, 3), 128);
  assert.equal(read(d.walker, 7), 3);
  assert.equal(read(d.walker, 13), 255);
  assert.equal(d.bytesPerBinding, 96);
  for (const n of [0, 1, 9, 8 * 65536]) assert.throws(() => dispatch(n, 0, 0));
  assert.throws(() => dispatch(8, 0, 0, 16));
  assert.throws(() => dispatch(8, 32, 0));
  assert.throws(() => dispatch(8, 0, 65536));
});

test('policy extension has no effect on the original snapshot or other stages', () => {
  const m = kernel((b, i, x) => b.xor(b.add(i, x), b.add(x, i)));
  const extended = optimize.derive('audit').use(tk.std.verifySSA);
  const c = compiler(m, extended);
  assert.equal(c.runs('scalar'), 0);
  assert.equal(c.get('optimized').fn('main').values('add').length, 0);
  assert.equal(m.fn('main').values('add').length, 2);
  assert.equal(c.runs('selected'), 0);
  assert.equal(c.get('optimized').run('main', [7, 8]), 0);
});

test('known bits discharge redundant masks and preserve unknown carries', () => {
  const body: Body = (b, i, x) => b.and(b.add(b.and(i, b.const(127)), b.shr(x, b.const(25))), b.const(255));
  compare(body, (x, i) => (i & 127) + (x >>> 25));
  const c = compiler(kernel(body));
  assert.equal(c.get('optimized').fn('main').values('and').length, 1);
  compare(
    (b, _, x) => b.and(b.add(x, b.const(1)), b.const(0xff)),
    (x) => (x + 1) & 255,
  );
  compare(
    (b, _, x) => b.and(b.shl(x, b.const(31)), b.const(0x7fffffff)),
    () => 0,
  );
});
