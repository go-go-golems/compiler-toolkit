// common/tables.ts: which tables are known at compile time, and the code tables made from them.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mid } from '@go-go-golems/ctk-mid';
import type { WasmModule } from '@go-go-golems/ctk-mid';
import type { AnyBuilder } from '@go-go-golems/compiler-toolkit';
import { CodeTables, constantTables, mostOf } from '../src/common/tables.ts';

/** a table of f, g (of the same type), h (of another), and a null element; `body`: more code in f */
function program(body?: (b: AnyBuilder) => void) {
  const p = mid.program(), [f, g, h] = [['f', 1], ['g', 1], ['h', 2]].map(([n, k]) => (p.tableIndex(n as string), p.declare(n as string, Array<'i32'>(k as number).fill('i32'), ['i32'])));
  for (const x of [f, g, h]) p.define(x, (b, a) => ((x === f && body?.(b)), b.ret(a)));
  const { module, ir } = p.finish();
  module.tables[0].limits = { min: 4, max: 4 };
  return { module, ir, sig: p.typeIndex(['i32'], ['i32']) };
}
const [F, G, H] = [0, 1, 2];

test('a private table that the code only reads is known', () => {
  const { module, ir, sig } = program(b => void b['table.get'](b['i32.const'](0), { table: 0, ty: 'funcref' }));
  assert.deepEqual(constantTables(module, ir), [[F, G, H, null]]);
  assert.deepEqual(new CodeTables(module, ir).of(0, sig)!.entries, [F, G, 'type', 'null']);
});

test('a table is not known when code writes it, others see it, or a segment is not', () => {
  const zero = (b: AnyBuilder) => b['i32.const'](0);
  const writes: ((b: AnyBuilder) => void)[] = [
    b => void b['table.set'](zero(b), b['ref.null']({ ty: 'funcref' }), { table: 0 }),
    b => void b['table.grow'](b['ref.null']({ ty: 'funcref' }), zero(b), { table: 0 }),
    b => void b['table.fill'](zero(b), b['ref.null']({ ty: 'funcref' }), zero(b), { table: 0 }),
    b => void b['table.copy'](zero(b), zero(b), zero(b), { dst: 0, src: 0 }),
    b => void b['table.init'](zero(b), zero(b), zero(b), { table: 0, elem: 0 }),
  ];
  for (const w of writes) {
    const { module, ir, sig } = program(w);
    assert.deepEqual(constantTables(module, ir), [null], String(w));
    assert.equal(new CodeTables(module, ir).of(0, sig), null);
  }
  const edits: ((m: WasmModule) => void)[] = [
    m => void m.exports.push({ kind: 'table', index: 0, name: 't' }),
    m => void (m.elems[0].offset = [{ op: 'global.get', x: 0 }]),
    m => void (m.elems[0].offset = [{ op: 'i32.const', value: 2 }]), // it does not fit: instantiation traps
    m => void (m.elems[0].init[1] = [{ op: 'global.get', x: 0 }]),
  ];
  for (const e of edits) {
    const { module, ir } = program();
    e(module);
    assert.deepEqual(constantTables(module, ir), [null], String(e));
  }
});

test('a passive segment and a later active one', () => {
  const { module, ir } = program();
  module.elems.push({ ...module.elems[0], mode: 'passive', init: [[{ op: 'ref.func', x: H }]] });
  module.elems.push({ ...module.elems[0], offset: [{ op: 'i32.const', value: 3 }], init: [[{ op: 'ref.func', x: G }]] });
  assert.deepEqual(constantTables(module, ir), [[F, G, H, G]]);
});

test('an index that is small enough needs no test, up to a byte', () => {
  const { module, ir, sig } = program(), codes = new CodeTables(module, ir), tab = '__ctkw_code_0_0';
  assert.deepEqual(codes.used(), []);
  assert.deepEqual(codes.through(0, sig), { tab, size: 4 });
  assert.deepEqual(codes.through(0, sig, 3), { tab });
  assert.deepEqual(codes.through(0, sig, 256), { tab, size: 4 }); // a table that long is not worth it
  assert.equal(codes.of(0, sig)!.entries.length, 4);
  assert.deepEqual(codes.through(0, sig, 9), { tab });
  assert.deepEqual(codes.of(0, sig)!.entries.slice(4), Array(6).fill('undefined'));
  assert.deepEqual(codes.through(0, sig), { tab, size: 4 });
  assert.deepEqual(codes.label(0, sig), { tab, size: 4 });
  assert.equal(codes.used().length, 1);
});

test('mostOf reads the bound of an index off its op', () => {
  const p = mid.program({ mems: [{ limits: { min: 1, max: 1 } }] }), f = p.declare('f', ['i32'], ['i32']), got: number[] = [];
  p.define(f, (b, x) => {
    const c = (n: number) => b['i32.const'](n);
    for (const v of [b['i32.load8_u'](x, { offset: 0, align: 0 }), c(7), c(-1), b['i32.and'](x, c(63)), b['i32.and'](c(63), x), b['i32.shr_u'](x, c(26)), b['i32.load'](x, { offset: 0, align: 2 }), x]) got.push(mostOf(v));
    b.ret(x);
  });
  assert.deepEqual(got, [255, 7, 0xffffffff, 63, 63, 63, Infinity, Infinity]);
});
