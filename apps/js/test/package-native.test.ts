import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { compileSource, compileWhole, runWhole, translate } from '../src/index.ts';

function compare(source: string) {
  const { program, refused } = compileSource(source);
  assert.deepEqual(refused, []);
  const { module, skipped } = translate(program);
  assert.deepEqual(skipped, []);
  const p = compileWhole(module, { gc: { interval: 1, verify: true } });
  assert.deepEqual([...p.rejected], []);
  const r = runWhole(p, 'native');
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout, execFileSync(process.execPath, ['-e', source], { encoding: 'utf8' }));
}

test('zero-delay callbacks retain arguments through GC, support cancellation and enqueue after pending work', () => {
  compare(`
    const schedule = setTimeout;
    const first = schedule(function (a, b) {
      console.log(this === first, a.value + b);
      schedule(() => console.log('nested'));
    }, 0, { value: 3 }, 4);
    const cancelled = schedule(() => console.log('cancelled'));
    schedule(() => console.log('second'));
    clearTimeout(cancelled);
    console.log('sync');
  `);
});

test('handler sees the old double on a failed call and the new integer on a failed coercion', () => {
  compare(`
    function read(x) {
      let delta = 1.5;
      try {
        x();
        delta = 0;
        ++x;
      } catch (e) {}
      return delta;
    }
    function f() {}
    f.valueOf = function () { throw 'coercion'; };
    console.log(read(null), read(f));
  `);
});

test('base class construction, method receivers and non-enumerable descriptors', () => {
  compare(`
    class Box {
      constructor(value) { this.value = value; this.target = new.target; }
      getValue() { return this.value; }
      static make(v) { return new Box(v); }
    }
    const b = Box.make(42);
    console.log(b.getValue(), b.target === Box, b instanceof Box, b.constructor === Box);
    console.log(Box.name, Box.length, Box.make.name, b.getValue.name, 'prototype' in Box.make);
    console.log(Object.keys(Box.prototype).length, Object.getOwnPropertyDescriptor(Box, 'prototype').writable);
    try { Box(); } catch (e) { console.log(e.name); }
    try { new b.getValue(); } catch (e) { console.log(e.name); }
    class Empty {}
    console.log(new Empty() instanceof Empty);
  `);
});

test('typed storage shares subarrays, copies slices and preserves signed and unsigned words through collection', () => {
  compare(`
    const enc = new TextEncoder();
    const bytes = enc.encode("Aé版😀\\ud800");
    console.log(enc.encoding, enc.encode().length, bytes instanceof Uint8Array, Array.from(bytes).join());
    const u = new Uint16Array([65537, -1, 42]);
    console.log(u.length, u.byteLength, u[0], u[1], u[3], Object.keys(u).join());
    const a = Uint8Array.from([1,2,3,4,5,6]);
    a.set(a.subarray(0, 3), 1);
    const v = new DataView(a.buffer, 1, 4);
    console.log(a[3], v.getUint32(0), v.getUint32(0, true));
    const copy = a.slice(1, 4);
    v.setUint32(0, 0xfedcba98);
    console.log(a[1], a[4], copy[0], v.getUint32(0), v.byteOffset);
    const t = new Uint32Array(new ArrayBuffer(8));
    t.fill(-1, -1);
    console.log(t[0], t[1], new Uint8Array(t.buffer)[4], ArrayBuffer.isView(t));
    const signed = new Int32Array(t.buffer);
    signed.label = 'live';
    signed[0] = 0x80000000;
    const sub = signed.subarray(1);
    const saved = signed.slice();
    signed.set(signed.subarray(0, 1), 1);
    console.log(signed.BYTES_PER_ELEMENT, t[0], signed[0], sub[0], saved[1], saved instanceof Int32Array);
    const view = new DataView(t.buffer);
    view.setInt32(0, -2, true);
    console.log(view.getInt32(0, true), view.getInt32(0), Int32Array.from(t)[0], new Int32Array(1).fill(-1)[0]);
    try { v.getUint32(1); } catch(e) { console.log(e.name); }
  `);
});

test('derived classes retain the target, public accessors and super receiver', () => {
  compare(`
    class A {
      constructor(x) { this.x = x; this.target = new.target; }
      get n() { return this.x; }
      set n(x) { this.x = x; }
      add(k) { return this.n + k; }
    }
    class B extends A {
      constructor(y) { super(y * 2); }
      add(k) { return super.add(k + 1); }
    }
    class C extends B {}
    const c = new C(5);
    console.log(c.target === C, c instanceof C, c instanceof A, c.n, c.add(1));
    c.n = 9;
    console.log(c.n, Object.getOwnPropertyDescriptor(A.prototype, 'n').get.name);
    class Failure extends Error {}
    const f = new Failure('failed');
    console.log(f instanceof Failure, f instanceof Error, f.message);
    class Broken extends A { constructor() { this.x = 1; } }
    try { new Broken(); } catch(e) { console.log(e.name); }
  `);
});

test('weak cache follows chains of live keys across copying collections and rehashes', () => {
  compare(`
    const a = {}, b = {}, first = new WeakMap(), next = new WeakMap();
    const seen = new WeakSet([a, b]);
    function connect(k) {
      const other = {};
      next.set(other, {value:42});
      first.set(k, other);
    }
    connect(a);
    const keep = [];
    for (let i = 0; i < 12; i++) {
      const k = {};
      if (i % 2) keep.push(k);
      first.set(k, {k, i});
    }
    console.log(next.get(first.get(a)).value, first.get(keep[3]).i);
    console.log(seen.has(a), seen.delete(a), seen.has(a), seen.has(b), first.has(b));
    try { seen.add(1); } catch(e) { console.log(e.name); }
  `);
});

test('mapping generators are lazy and tagged templates retain their frozen site identity', () => {
  compare(`
    function* map(xs, f) { for (const x of xs) yield f(x); }
    const values = [1,2,3];
    const it = map(values, x => x * 2);
    values[0] = 9;
    console.log(it.next().value, it.return(7).value, it.next().done);
    const m = new Map(map(new Map([['a', 3]]).entries(), ([k,v]) => [v, k]));
    console.log(m.get(3));
    function tag(parts) { return parts; }
    function site(x) { return tag\`a\\n\${x}b\`; }
    const t = site(1);
    console.log(t === site(2), t === tag\`a\\n\${3}b\`, t.raw[0], Object.isFrozen(t), Object.isFrozen(t.raw));
    console.log('  ok'.trimLeft(), String.prototype.trimLeft === String.prototype.trimStart);
  `);
});

test('selected bodies preserve omitted declarations and stop on an unplanned call', () => {
  const { program } = compileSource(`
    function omitted(x, y) { console.log('entered'); }
    console.log(omitted.name, omitted.length);
    try { omitted(); } catch (e) { console.log('caught'); }
  `);
  const { module, skipped } = translate(program, new Set(['main']));
  assert.deepEqual(skipped, []);
  const p = compileWhole(module);
  assert.deepEqual(p.compiled, ['main']);
  const r = runWhole(p, 'native');
  assert.equal(r.stdout, 'omitted 2\n');
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /ctk-js: abort/);
});

test('source block and catch contexts use their own captured slot counts', () => {
  const source = `
    let a, b;
    { const x = 1, y = 2; a = () => x + y; }
    try { throw 4; } catch (e) { b = () => e; }
    console.log(a(), b());
  `;
  const { program } = compileSource(source);
  const { module } = translate(program);
  const slots = module.fns.flatMap(f => f.values('ctx_new'))
    .map(v => [v.attrs.scope, v.attrs.slots]).filter(([kind]) => kind !== 'function');
  assert.deepEqual(slots, [['block', 2], ['catch', 1]]);
  compare(source);
});

test('a call before try propagates past the later handler and its live values', () => {
  compare(`
    function read(before, inside) {
      before();
      let first = true;
      try {
        inside();
        first = false;
        inside();
      } catch (e) { return first; }
    }
    function fail() { throw 'outer'; }
    function ok() {}
    try { console.log(read(fail, ok)); } catch (e) { console.log(e); }
    let n = 0;
    console.log(read(ok, fail), read(ok, () => { if (n++) fail(); }));
  `);
});

test('compiler words preserve signed ranges, aliased image bytes and Mid JSON constants', () => {
  compare(`
    const max = BigInt('18446744073709551615');
    const min = -BigInt('0x8000000000000000');
    console.log(typeof min, min.toString(), max.toString(), min < -BigInt(1), max > -min);
    console.log(BigInt.asIntN(64, max) === BigInt(-1), Number(BigInt.asIntN(32, BigInt('0xffffffff'))));
    console.log(String(BigInt.asUintN(64, min)), String(BigInt.asIntN(0, max)), !BigInt(0));
    const data = new ArrayBuffer(12);
    const dv = new DataView(data, 2, 9);
    dv.setUint8(0, 255);
    dv.setUint16(1, 0x8123);
    dv.setUint16(3, 0x4567, true);
    console.log(new Uint8Array(data)[2], dv.getUint32(1));
    dv.setBigInt64(1, min, true);
    console.log(String(dv.getBigInt64(1,true)), String(dv.getBigUint64(1)));
    dv.setBigUint64(1, max);
    console.log(String(dv.getBigInt64(1)), String(dv.getBigUint64(1,true)));
    dv.setFloat64(1, -1.5, true);
    const bits = dv.getBigUint64(1, true);
    dv.setBigUint64(1, bits);
    console.log(dv.getFloat64(1), JSON.stringify({bits}, (k,v) => typeof v === 'bigint' ? {$big:v.toString()} : v));
    try { dv.setFloat64(2, 42); } catch (e) { console.log(e.name); }
  `);
});
