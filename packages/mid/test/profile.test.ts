// profile.test.ts — instrument/profile.ts: the counters are exact on small programs with known call and loop counts,
// the instrumented program computes what the original computes, the timed mode's inclusive and self times follow a
// clock the test controls, and adding the clock's import renumbers every function.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue } from '@go-go-golems/compiler-toolkit';
import { Mid, Trap, profileMid, readProfile, typedParams, verifyMid } from '@go-go-golems/ctk-mid';
import type { MidGlobal, MidRuntime, MidType, ModuleMeta, ProfileMode, WasmModule } from '@go-go-golems/ctk-mid';

type V = AnyValue;
interface FnSpec {
  name: string;
  params: MidType[];
  results: MidType[];
  body: (b: AnyBuilder, ...ps: V[]) => void;
}

/** a module of functions (index = imports + position) and its description: one page of memory, f exported */
function program(...fns: FnSpec[]) {
  const mod = Mid.module();
  fns.forEach((s, i) => {
    const f = mod.fn(s.name, s.params.map(() => null), (b, ...ps) => s.body(b as unknown as AnyBuilder, ...(ps as V[])));
    Object.assign(f.meta, { index: i, params: s.params, results: s.results });
  });
  const funcTypes = fns.map(s => ({ params: s.params.map(t => (t === 'ptr' ? 'i32' : t)), results: s.results.map(t => (t === 'ptr' ? 'i32' : t)) }));
  Object.assign(mod.meta, { fnNames: fns.map(s => s.name), funcTypes, types: [], imports: 0, globals: [], tables: [] } satisfies ModuleMeta);
  mod.apply(tk.seq(tk.std.verifySSA, verifyMid));
  const desc: WasmModule = {
    tags: [],
    types: [], imports: [], funcs: fns.map(() => 0), tables: [], mems: [{ limits: { min: 1 } }], globals: [],
    exports: [{ name: 'f', kind: 'func', index: 0 }], start: null,
    elems: [{ type: 'funcref', mode: 'active', table: 0, offset: [{ op: 'i32.const', value: 1 }], init: [[{ op: 'ref.func', x: 1 }]] }],
    dataCount: null, codes: [], datas: [], names: new Map(fns.map((s, i) => [i, s.name])), customs: [],
  };
  return { mod, desc };
}

/** run `name`: memory of the description's size, calls through the module, imports from `host` */
function run(mod: ReturnType<typeof program>['mod'], desc: WasmModule, args: unknown[], host: Record<string, () => unknown> = {}, name = 'f') {
  const buf = new ArrayBuffer(desc.mems[0]!.limits.min * 65536);
  const u8 = new Uint8Array(buf);
  const dv = new DataView(buf);
  const globals: MidGlobal[] = [];
  const meta = mod.meta as ModuleMeta;
  const fail = () => {
    throw new Error('not in this test');
  };
  const ctx: MidRuntime = {
    mem0: () => ({ u8, dv, size: buf.byteLength, pages: buf.byteLength / 65536, grow: () => -1, fill: fail, copyWithin: fail }),
    strictBounds: false,
    globals,
    stackPointer: undefined as unknown as MidGlobal,
    tables: [],
    funcs: [],
    call: (f: number, a: unknown[]) => {
      if (f < meta.imports) {
        const imp = desc.imports.filter(i => i.desc.kind === 'func')[f]!;
        return [host[`${imp.module}.${imp.name}`]!()];
      }
      return mod.run(meta.fnNames[f]!, a, ctx) as unknown[];
    },
    callIndirect: fail,
    memoryInit: fail,
    dataDrop: fail,
    tableInit: fail,
    elemDrop: fail,
    tableCopy: fail,
  };
  const r = mod.run(name, args, ctx) as unknown[];
  return { r, u8 };
}

// f(n): s = 0; for i < n: s += g(i); return s + h(s)   g(x) = x * 3 + 1   h(x) = x & 7
const G: FnSpec = { name: 'g', params: ['i32'], results: ['i32'], body: (b, x) => b.ret(b['i32.add'](b['i32.mul'](x, b['i32.const'](3)), b['i32.const'](1))) };
const H: FnSpec = { name: 'h', params: ['i32'], results: ['i32'], body: (b, x) => b.ret(b['i32.and'](x, b['i32.const'](7))) };
const F: FnSpec = {
  name: 'f', params: ['i32'], results: ['i32'],
  body: (b, n) => {
    const head = b.block('head'), exit = b.block('exit');
    const [i, s] = typedParams(b, head, ['i32', 'i32']);
    const [r] = typedParams(b, exit, ['i32']);
    const z = b['i32.const'](0);
    b.br(b['i32.lt_s'](z, n), head.to(z, z), exit.to(z)).at(head);
    const s1 = b['i32.add'](s, b.call(i, { func: 1, ty: 'i32' }));
    const i1 = b['i32.add'](i, b['i32.const'](1));
    b.br(b['i32.lt_s'](i1, n), head.to(i1, s1), exit.to(s1)).at(exit);
    b.ret(b['i32.add'](r, b.call(r, { func: 2, ty: 'i32' })));
  },
};
const expected = (n: number) => {
  let s = 0;
  for (let i = 0; i < n; i++) s += i * 3 + 1;
  return s + (s & 7);
};

for (const mode of ['calls', 'blocks', 'time'] as ProfileMode[])
  test(`profile ${mode}: the same results, exact counts`, () => {
    const { mod, desc } = program(F, G, H);
    for (const n of [0, 1, 5]) assert.deepEqual(run(mod, desc, [n]).r, [expected(n)]);
    const layout = profileMid(mod, desc, { mode });
    mod.apply(tk.seq(tk.std.verifySSA, verifyMid));
    assert.equal(layout.base, 65536);
    assert.equal(desc.mems[0]!.limits.min, 2);
    let t = 0;
        // an f64 result is its bits in mid's evaluation
    const bits = new DataView(new ArrayBuffer(8));
    const host = { 'ctk_profile.clock': () => (bits.setFloat64(0, (t += 10), true), bits.getBigUint64(0, true)) };
    const { r, u8 } = run(mod, desc, [5], host);
    assert.deepEqual(r, [expected(5)]);
    const p = readProfile(layout, u8.subarray(layout.base, layout.base + layout.bytes));
    const calls = Object.fromEntries(p.functions.map(f => [f.name, f.calls]));
    assert.deepEqual(calls, { f: 1, g: 5, h: 1 });
    if (mode === 'calls') assert.equal(p.blocks.length, 0);
    else {
      const blocks = Object.fromEntries(p.blocks.map(b => [`${b.fn}:${b.block}`, b.count]));
      assert.equal(blocks['f:head'], 5);
      assert.equal(blocks['f:exit'], 1);
      assert.equal(blocks['g:' + mod.fn('g').entry.name], 5);
    }
    if (mode === 'time') {
      // the clock advances 10 a reading; each call of g and h reads it twice in a row (+10), f around all of them:
      // f reads 1, then g 5 × 2 and h 2, then f its last: f's inclusive time is 13 readings × 10 = 130, its self
      // time 130 - 6 × 10 (its callees' inclusive times)
      const by = Object.fromEntries(p.functions.map(f => [f.name, [f.inclNs, f.selfNs]]));
      assert.deepEqual(by, { f: [130, 70], g: [50, 50], h: [10, 10] });
      // the import came first: every defined function moved up by one
      assert.equal((mod.meta as ModuleMeta).imports, 1);
      assert.deepEqual(desc.exports[0], { name: 'f', kind: 'func', index: 1 });
      assert.deepEqual(desc.elems[0]!.init[0]![0], { op: 'ref.func', x: 2 });
      assert.equal(desc.names.get(0), '__ctk_profile_clock');
    }
  });

test('profile: a function whose entry is a loop header counts its calls, not its iterations', () => {
  // f(): the entry block loops back to itself (as tre leaves a loop at the entry): x = M[64]; M[64] = x + 1; while x < 4
  const L: FnSpec = {
    name: 'f', params: [], results: ['i32'],
    body: b => {
      const entry = b.current, done = b.block('done');
      const a = b['i32.const'](64);
      const x = b['i32.load'](a, { offset: 0, align: 2 });
      b['i32.store'](a, b['i32.add'](x, b['i32.const'](1)), { offset: 0, align: 2 });
      b.br(b['i32.lt_s'](x, b['i32.const'](4)), entry.to(), done.to()).at(done);
      b.ret(x);
    },
  };
  const { mod, desc } = program(L);
  assert.equal((mod.fn('f') as any).entry.preds.length, 1);
  const layout = profileMid(mod, desc, { mode: 'blocks' });
  mod.apply(tk.seq(tk.std.verifySSA, verifyMid));
  const { r, u8 } = run(mod, desc, []);
  assert.deepEqual(r, [4]);
  const p = readProfile(layout, u8.subarray(layout.base, layout.base + layout.bytes));
  assert.equal(p.functions[0]!.calls, 1);
  // the loop's block ran five times (x = 0..4)
  assert.equal(p.blocks.find(b => b.block !== 'done')!.count, 5);
});

test('profile: a program without its own memory is refused', () => {
  const { mod, desc } = program(G);
  desc.mems = [];
  assert.throws(() => profileMid(mod, desc), /memory 0/);
  void Trap;
});
