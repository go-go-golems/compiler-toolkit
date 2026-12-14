// The optimizer's passes (opt/: simplify, inline, tre, gvn, licm, and mid.standard.run in order): each transformation
// happens where it should, does not where it would be wrong, and what a function computes is the same before and
// after on the interpreter (results, traps; a UBError before may become anything, never the other way round), on
// hand-made functions and on random ones.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue } from '@go-go-golems/compiler-toolkit';
import { COLD, Mid, MidControl, mid, readMid, writeMid, Trap, f32bits, f64bits, UBError, gvnFunction, inlineCalls, licmFunction, removeDeadFunctions, simplifyFunction, srFunction, treFunction, typedParams, unswitchFunction, verifyMid } from '@go-go-golems/ctk-mid';
import type { MidObservation, MidPlan, MidGlobal, MidRuntime, MidType, ModuleMeta, WasmModule } from '@go-go-golems/ctk-mid';

type V = AnyValue;

/** a runtime with one page of memory, global 0 the stack pointer (at 32768), calls through the module */
function runtime(mod?: { run(n: string, a: unknown[], c: unknown): unknown; meta: ModuleMeta }): MidRuntime {
  const buf = new ArrayBuffer(65536);
  const u8 = new Uint8Array(buf),
    dv = new DataView(buf);
  const globals: MidGlobal[] = [{ value: 32768 }, { value: 0 }];
  const oob = (): never => {
    throw new Trap('out of bounds memory access');
  };
  const fail = () => {
    throw new Error('not in this test');
  };
  const ctx: MidRuntime = {
    mem0: () => ({
      u8,
      dv,
      size: buf.byteLength,
      pages: 1,
      grow: () => -1,
      // bounds as Wasm checks them: a typed array's fill and copyWithin clamp silently (PR #18 review)
      fill: (d: number, x: number, n: number) => (d + n > u8.length ? oob() : void u8.fill(x, d, d + n)),
      copyWithin: (d: number, s: number, n: number) => (d + n > u8.length || s + n > u8.length ? oob() : void u8.copyWithin(d, s, s + n)),
    }),
    strictBounds: false,
    globals,
    stackPointer: globals[0]!,
    tables: [],
    funcs: [],
    call: (f: number, args: unknown[]) => (mod ? (mod.run(mod.meta.fnNames[f]!, args, ctx) as unknown[]) : fail()),
    callIndirect: fail,
    memoryInit: fail,
    dataDrop: fail,
    tableInit: fail,
    elemDrop: fail,
    tableCopy: fail,
  };
  return ctx;
}

interface FnSpec {
  name: string;
  params: MidType[];
  results: MidType[];
  body: (b: AnyBuilder, ...ps: V[]) => void;
}
/** a module of functions (index = position), verified */
function module(...fns: FnSpec[]) {
  const mod = Mid.module();
  fns.forEach((s, i) => {
    const f = mod.fn(s.name, s.params.map(() => null), (b, ...ps) => s.body(b as unknown as AnyBuilder, ...(ps as V[])));
    Object.assign(f.meta, { index: i, params: s.params, results: s.results });
  });
  Object.assign(mod.meta, {
    fnNames: fns.map(s => s.name),
    funcTypes: fns.map(s => ({ params: s.params.map(t => (t === 'ptr' ? 'i32' : t)), results: s.results.map(t => (t === 'ptr' ? 'i32' : t)) })),
    types: [],
    imports: 0,
    globals: [
      { type: 'i32', mutable: true },
      { type: 'i32', mutable: true },
    ],
    tables: [],
    stackPointer: 0,
  } satisfies ModuleMeta);
  mod.apply(tk.seq(tk.std.verifySSA, verifyMid));
  return mod;
}
const fnOf = (mod: ReturnType<typeof module>, name = 'f') => mod.fn(name) as any;
const kinds = (f: any): string[] => (f.values() as V[]).map(v => v.kind);
const count = (f: any, kind: string) => kinds(f).filter(k => k === kind).length;

/** what a call computes: its results, a trap's message, or 'UB' */
function outcome(mod: ReturnType<typeof module>, args: unknown[], name = 'f'): unknown {
  try {
    const r = mod.run(name, args, runtime(mod as any)) as unknown[];
    return r.map(x => (typeof x === 'bigint' ? `${x}n` : x));
  } catch (e) {
    if (e instanceof UBError) return 'UB';
    if (e instanceof Trap) return `trap: ${e.message}`;
    throw e;
  }
}
/** the outcomes of a list of calls agree, a UBError before allowing anything after */
function agrees(before: unknown[], after: unknown[], what: string): void {
  before.forEach((b, i) => {
    if (b !== 'UB') assert.deepEqual(after[i], b, `${what}: call ${i}`);
  });
}
/** apply `pass` to a copy and check it against the original on these calls */
function differential(mod: ReturnType<typeof module>, calls: unknown[][], pass: (m: ReturnType<typeof module>) => void, name = 'f') {
  const before = calls.map(a => outcome(mod, a, name));
  const opt = mod.clone() as ReturnType<typeof module>;
  pass(opt);
  opt.apply(tk.seq(tk.std.verifySSA, verifyMid));
  agrees(before, calls.map(a => outcome(opt, a, name)), name);
  return opt;
}
const ints = [0, 1, -1, 2, 7, 31, 32, 33, 100, -100, 0x7fffffff, -0x80000000, 12345678, -987654];

// ------------------------------------------------------------------ simplify

test('simplify: constants fold, identities go, and branches on constants become jumps', () => {
  const mod = module({
    name: 'f', params: ['i32'], results: ['i32'],
    body: (b, x) => {
      const t = b.block('t'), e = b.block('e');
      const k = b['i32.mul'](b['i32.add'](b['i32.const'](2), b['i32.const'](3)), b['i32.const'](4)); // 20
      const y = b['i32.add'](b['i32.mul'](x, b['i32.const'](1)), b['i32.const'](0));
      b.br(b['i32.lt_s'](b['i32.const'](1), b['i32.const'](2)), t.to(), e.to()).at(t);
      b.ret(b['i32.add'](y, k)).at(e);
      b.ret(b['i32.const'](-1));
    },
  });
  const opt = differential(mod, ints.map(x => [x]), m => void simplifyFunction(m.fn('f') as any));
  const f = fnOf(opt);
  assert.equal(f.blocks.length, 1);
  assert.deepEqual(kinds(f), ['i32.const', 'i32.add', 'ret']);
});

test('simplify: x * 2.0 is x + x in f64 and f32, either side; x * 2.5 and x * -2.0 stay multiplications', () => {
  const two = (w: 'f64' | 'f32', c: number) => (w === 'f64' ? f64bits(c) : f32bits(c));
  for (const w of ['f64', 'f32'] as const) {
    const mod = module({
      name: 'f', params: [w], results: [w],
      body: (b, x) => {
        const k = (c: number) => b[`${w}.const`](two(w, c));
        b.ret(b[`${w}.add`](b[`${w}.add`](b[`${w}.mul`](x, k(2)), b[`${w}.mul`](k(2), x)), b[`${w}.add`](b[`${w}.mul`](x, k(2.5)), b[`${w}.mul`](x, k(-2)))));
      },
    });
    const values = [0, -0, 1, -1.5, 3.25, 1e308, -1e308, 2 ** -1074, Infinity, -Infinity, NaN, 1.7976931348623157e308];
    const opt = differential(mod, values.map(x => [two(w, x)]), m => void simplifyFunction(m.fn('f') as any));
    assert.equal(count(fnOf(opt), `${w}.mul`), 2, w);
    assert.equal(count(fnOf(opt), `${w}.add`), 5, w);
  }
});

test('simplify: rotates in their forms become rotl; a xor of shifts by a variable count does not', () => {
  const mod = module({
    name: 'f', params: ['i32', 'i32'], results: ['i32', 'i32', 'i32', 'i32'],
    body: (b, x, k) => {
      const c32 = b['i32.const'](32);
      const r1 = b['i32.or'](b['i32.shl'](x, k), b['i32.shr_u'](x, b['i32.sub'](c32, k)));
      const r2 = b['i32.or'](b['i32.shr_u'](x, b['i32.const'](25)), b['i32.shl'](x, b['i32.const'](7)));
      const r3 = b['i32.or'](b['i32.shl'](x, k), b['i32.shr_u'](x, b['i32.and'](b['i32.sub'](b['i32.const'](0), k), b['i32.const'](31))));
      // x ^ x = 0 for k = 0, but rotl(x, 0) = x: not a rotate
      const r4 = b['i32.xor'](b['i32.shl'](x, k), b['i32.shr_u'](x, b['i32.sub'](c32, k)));
      b.ret(r1, r2, r3, r4);
    },
  });
  const calls = ints.flatMap(x => [0, 1, 7, 31, 32, 40].map(k => [x, k]));
  const opt = differential(mod, calls, m => void simplifyFunction(m.fn('f') as any));
  assert.equal(count(fnOf(opt), 'i32.rotl'), 3);
  assert.equal(count(fnOf(opt), 'i32.xor'), 1);
});

test('simplify: a shift by a negative constant count is masked as Wasm does, when constants move outward (PR #16 review)', () => {
  const mod = module({
    name: 'f', params: ['i32', 'i64'], results: ['i32', 'i64'],
    body: (b, x, y) => {
      // (x + 1) << -1 is (x + 1) << 31; (y + 3) << -60 is (y + 3) << 4
      const r32 = b['i32.shl'](b['i32.add'](x, b['i32.const'](1)), b['i32.const'](-1));
      const r64 = b['i64.shl'](b['i64.add'](y, b['i64.const'](3n)), b['i64.const'](-60n));
      b.ret(r32, r64);
    },
  });
  assert.deepEqual(outcome(mod, [2, 5n]), [-2147483648, '128n']);
  differential(mod, ints.map(x => [x, BigInt(x)]), m => void simplifyFunction(m.fn('f') as any));
});

test('simplify: four byte loads of a word are one load, four byte stores one store; divisions by powers of two', () => {
  const mod = module({
    name: 'f', params: ['i32', 'i32'], results: ['i32', 'i32', 'i32', 'i32'],
    body: (b, x, y) => {
      const p = b['ptr.fromint'](b['i32.const'](256));
      const byte = (o: number) => b['i32.load8_u'](p, { offset: o, align: 0 });
      const sh = (v: V, k: number) => b['i32.shl'](v, b['i32.const'](k));
      b['i32.store'](p, y, { offset: 0, align: 2 });
      const w = b['i32.or'](b['i32.or'](byte(0), sh(byte(1), 8)), b['i32.or'](sh(byte(2), 16), sh(byte(3), 24)));
      const st = (o: number, k: number) => b['i32.store8'](p, b['i32.and'](b['i32.shr_u'](x, b['i32.const'](k)), b['i32.const'](255)), { offset: 8 + o, align: 0 });
      st(0, 0);
      st(1, 8);
      st(2, 16);
      st(3, 24);
      b.ret(w, b['i32.load'](p, { offset: 8, align: 2 }), b['i32.div_s'](x, b['i32.const'](8)), b['i32.rem_s'](x, b['i32.const'](4)));
    },
  });
  const opt = differential(mod, ints.flatMap(x => [[x, 0x12345678], [x, -2]]), m => void simplifyFunction(m.fn('f') as any, { memoryUB: true }));
  const f = fnOf(opt);
  assert.equal(count(f, 'i32.load8_u'), 0);
  assert.equal(count(f, 'i32.store8'), 0);
  assert.equal(count(f, 'i32.div_s') + count(f, 'i32.rem_s'), 0);
});

test('simplify: an inbounds offset folds into the access; without the fact it stays', () => {
  const mod = module({
    name: 'f', params: ['ptr', 'i32'], results: ['i32'],
    body: (b, p, x) => {
      b['i32.store'](b['ptr.add'](p, b['i32.const'](8), { inbounds: true }), x, { offset: 0, align: 2 });
      b.ret(b['i32.load'](b['ptr.add'](p, b['i32.const'](8)), { offset: 0, align: 2 }));
    },
  });
  const opt = differential(mod, [[256, 5], [1000, -3]], m => void simplifyFunction(m.fn('f') as any));
  const f = fnOf(opt);
  const store = (f.values() as V[]).find(v => v.kind === 'i32.store')!;
  assert.equal(store.attrs.offset, 8);
  assert.equal((f.values() as V[]).find(v => v.kind === 'i32.load')!.attrs.offset, 0);
});

test('simplify: a small constant-size copy becomes loads then stores (memmove on overlap), only where memory is UB', () => {
  // f(d, s): fill 32 bytes at 256 with 1..32, copy 13 bytes from 256 + s to 256 + d, return a checksum of the area
  const mod = module({
    name: 'f', params: ['i32', 'i32'], results: ['i32'],
    body: (b, d, s) => {
      const base = (k: number) => b['ptr.fromint'](b['i32.const'](256 + k));
      for (let k = 0; k < 32; k += 4) b['i32.store'](base(k), b['i32.const'](((k + 1) | ((k + 2) << 8) | ((k + 3) << 16) | ((k + 4) << 24)) | 0), { offset: 0, align: 2 });
      b['memory.copy'](b['ptr.fromint'](b['i32.add'](b['i32.const'](256), d)), b['ptr.fromint'](b['i32.add'](b['i32.const'](256), s)), b['i32.const'](13));
      let h = b['i32.const'](0);
      for (let k = 0; k < 32; k += 4) h = b['i32.add'](b['i32.mul'](h, b['i32.const'](31)), b['i32.load'](base(k), { offset: 0, align: 2 }));
      b.ret(h);
    },
  });
  const calls = [[0, 16], [3, 0], [0, 3], [10, 12], [5, 5]];
  const opt = differential(mod, calls, m => void simplifyFunction(m.fn('f') as any, { memoryUB: true }));
  assert.equal(count(fnOf(opt), 'memory.copy'), 0);
  const kept = differential(mod, calls, m => void simplifyFunction(m.fn('f') as any));
  assert.equal(count(fnOf(kept), 'memory.copy'), 1);
});

// ------------------------------------------------------------------ inline

test('inline: small callees (with a frame, and with two results through proj) are copied in; recursion is not', () => {
  const mod = module(
    {
      name: 'f', params: ['i32'], results: ['i32'],
      body: (b, x) => b.ret(b['i32.add'](b.call(x, { func: 1, ty: 'i32' }), b.call(x, { func: 2, ty: 'i32' }))),
    },
    {
      // g(x): a frame slot written and read back
      name: 'g', params: ['i32'], results: ['i32'],
      body: (b, x) => {
        const fp = b['frame.enter']();
        const s = b['stack.slot'](fp, { size: 4, align: 4 });
        b['i32.store'](s, b['i32.mul'](x, b['i32.const'](3)), { offset: 0, align: 2 });
        const r = b['i32.load'](s, { offset: 0, align: 2 });
        b['frame.leave'](fp);
        b.ret(r);
      },
    },
    {
      // h(x) = x <= 0 ? 0 : x + h(x - 1): recursive, not inlined
      name: 'h', params: ['i32'], results: ['i32'],
      body: (b, x) => {
        const t = b.block('t'), e = b.block('e');
        b.br(b['i32.le_s'](x, b['i32.const'](0)), t.to(), e.to()).at(t);
        b.ret(b['i32.const'](0)).at(e);
        b.ret(b['i32.add'](x, b.call(b['i32.sub'](x, b['i32.const'](1)), { func: 2, ty: 'i32' })));
      },
    },
  );
  const opt = differential(mod, [[0], [1], [5], [-3], [100]], m => void inlineCalls(m, { selfLevels: 0 }));
  const calls = (fnOf(opt).values() as V[]).filter(v => v.kind === 'call').map(v => v.attrs.func);
  assert.deepEqual(calls, [2]);
  assert.equal(count(fnOf(opt), 'frame.enter'), 1);
});

test('inline: a callee that had two calls inlined is copied whole (the spec suite\'s endianness: store64 → store32 → store16)', () => {
  // h(a, v) stores two bytes, g(a, v) calls h twice, f(a, v) calls g twice: g's copies of h are laid out after the
  // block of each call, the second call's before the first's, and g's body must still copy in dominance order
  const st = (name: string, callee: number | null, step: number, shift: number): FnSpec => ({
    name, params: ['i32', 'i32'], results: [],
    body: (b, a, v) => {
      if (callee === null) {
        b['i32.store8'](b['ptr.fromint'](a), v, { offset: 0, align: 0 });
        b['i32.store8'](b['ptr.fromint'](b['i32.add'](a, b['i32.const'](1))), b['i32.shr_u'](v, b['i32.const'](8)), { offset: 0, align: 0 });
      } else {
        b.call(a, v, { func: callee, ty: '' });
        b.call(b['i32.add'](a, b['i32.const'](step)), b['i32.shr_u'](v, b['i32.const'](shift)), { func: callee, ty: '' });
      }
      b.ret();
    },
  });
  const mod = module(
    { ...st('f', 1, 4, 0), results: ['i32'], body: (b, a, v) => {
      b.call(a, v, { func: 1, ty: '' });
      b.call(b['i32.add'](a, b['i32.const'](4)), b['i32.xor'](v, b['i32.const'](-1)), { func: 1, ty: '' });
      b.ret(b['i32.add'](b['i32.load'](b['ptr.fromint'](a), { offset: 0, align: 2 }), b['i32.load'](b['ptr.fromint'](a), { offset: 4, align: 2 })));
    } },
    st('g', 2, 2, 16),
    st('h', null, 0, 0),
  );
  const opt = differential(mod, [[256, 0x12345678], [300, -2]], m => void inlineCalls(m, { selfLevels: 0 }));
  assert.equal(count(fnOf(opt), 'call'), 0);
});

/** g(x): a chain of `steps` multiply-adds, `steps * 4` values or so: well above the inliner's size limit for large steps */
const chain = (name: string, steps: number): FnSpec => ({
  name, params: ['i32'], results: ['i32'],
  body: (b, x) => {
    let v = x;
    for (let k = 1; k <= steps; k++) v = b['i32.add'](b['i32.mul'](v, b['i32.const'](2 * k + 1)), b['i32.const'](k));
    b.ret(v);
  },
});

test('inline: blocks marked cold do not count toward a callee\'s size, and their copies stay cold', () => {
  // g(x) = x < 0 ? a chain of 40 values : x + 1; over maxCallee whole, under it without the chain's block
  const callee = (cold: boolean): FnSpec => ({
    name: 'g', params: ['i32'], results: ['i32'],
    body: (b, x) => {
      const slow = b.block('slow'), fast = b.block('fast');
      if (cold) COLD.set(slow, true);
      b.br(b['i32.lt_s'](x, b['i32.const'](0)), slow.to(), fast.to()).at(slow);
      let v = x;
      for (let k = 1; k <= 10; k++) v = b['i32.add'](b['i32.mul'](v, b['i32.const'](2 * k + 1)), b['i32.const'](k));
      b.ret(v).at(fast);
      b.ret(b['i32.add'](x, b['i32.const'](1)));
    },
  });
  for (const cold of [false, true]) {
    const mod = module({ name: 'f', params: ['i32'], results: ['i32'], body: (b, x) => b.ret(b.call(x, { func: 1, ty: 'i32' })) }, callee(cold));
    const opt = differential(mod, [[0], [5], [-3], [-1000]], m => void inlineCalls(m, { selfLevels: 0, maxCallee: 12 }));
    assert.equal(count(fnOf(opt), 'call'), cold ? 0 : 1, cold ? 'marked: inlined' : 'unmarked: too large');
    if (cold) assert.deepEqual((fnOf(opt).blocks as { name: string }[]).filter(blk => COLD.has(blk)).map(blk => blk.name.split('.')[1]), ['slow']);
  }
});

test('inline: an always_inline callee is copied whatever its size; a recursive one is not, and is reported once', () => {
  const mod = module(
    {
      name: 'f', params: ['i32'], results: ['i32'],
      body: (b, x) => b.ret(b['i32.add'](b['i32.add'](b.call(x, { func: 1, ty: 'i32' }), b.call(x, { func: 2, ty: 'i32' })), b.call(x, { func: 2, ty: 'i32' }))),
    },
    chain('big', 20),
    {
      // h(x) = x <= 0 ? 0 : x + h(x - 1): recursive, never copied, always_inline or not
      name: 'h', params: ['i32'], results: ['i32'],
      body: (b, x) => {
        const t = b.block('t'), e = b.block('e');
        b.br(b['i32.le_s'](x, b['i32.const'](0)), t.to(), e.to()).at(t);
        b.ret(b['i32.const'](0)).at(e);
        b.ret(b['i32.add'](x, b.call(b['i32.sub'](x, b['i32.const'](1)), { func: 2, ty: 'i32' })));
      },
    },
  );
  for (const k of ['big', 'h']) fnOf(mod, k).meta.alwaysInline = true;
  const log: string[] = [];
  let stats: unknown;
  const opt = differential(mod, [[0], [1], [5], [-3], [100]], m => void (stats = inlineCalls(m, { selfLevels: 0, maxCallee: 10, log: s => log.push(s) })));
  const calls = (fnOf(opt).values() as V[]).filter(v => v.kind === 'call').map(v => v.attrs.func);
  assert.deepEqual(calls, [2, 2]);
  assert.deepEqual(stats, { calls: 1, self: 0, always: 1, alwaysRefused: 2 });
  assert.deepEqual(log, ['inline: always_inline function h not inlined: it is recursive']);
});

test('inline: copies of always_inline callees stop where the caller would grow past maxAlwaysCaller, reported', () => {
  const call = (b: AnyBuilder, x: V) => b.call(x, { func: 1, ty: 'i32' });
  const mod = module(
    { name: 'f', params: ['i32'], results: ['i32'], body: (b, x) => b.ret(call(b, call(b, call(b, x)))) },
    chain('big', 20),
  );
  fnOf(mod, 'big').meta.alwaysInline = true;
  const n = (fnOf(mod, 'big').values() as V[]).length;
  const log: string[] = [];
  // room for two copies of big in f, not three
  const opt = differential(mod, [[0], [3], [-7]], m => void inlineCalls(m, { selfLevels: 0, maxAlwaysCaller: 2 * n + 10, log: s => log.push(s) }));
  assert.equal(count(fnOf(opt), 'call'), 1);
  assert.deepEqual(log, [`inline: always_inline function big not inlined: a caller (f) would grow past ${2 * n + 10} values`]);
});

// ------------------------------------------------------------------ dead functions

test('dead functions: what no export, table or live call reaches goes, and the rest is renumbered', () => {
  // f (exported) calls g, g calls k; t is only in the table; h and u (which calls k) nothing reaches
  const leaf = (name: string, k: number): FnSpec => ({ name, params: ['i32'], results: ['i32'], body: (b, x) => b.ret(b['i32.add'](x, b['i32.const'](k))) });
  const caller = (name: string, callee: number, k: number): FnSpec => ({
    name, params: ['i32'], results: ['i32'],
    body: (b, x) => b.ret(b['i32.mul'](b.call(x, { func: callee, ty: 'i32' }), b['i32.const'](k))),
  });
  const mod = module(caller('f', 1, 3), caller('g', 3, 5), leaf('h', 1), leaf('k', 7), leaf('t', 11), caller('u', 3, 2));
  const desc: WasmModule = {
    tags: [],
    types: [], imports: [], funcs: [0, 0, 0, 0, 0, 0], tables: [], mems: [], globals: [],
    exports: [{ name: 'f', kind: 'func', index: 0 }], start: null,
    elems: [{ type: 'funcref', mode: 'active', table: 0, offset: [{ op: 'i32.const', value: 1 }], init: [[{ op: 'ref.func', x: 4 }]] }],
    dataCount: null, codes: [], datas: [], names: new Map([0, 1, 2, 3, 4, 5].map(i => [i, `n${i}`])), customs: [],
  };
  const opt = differential(mod, ints.map(x => [x]), m => assert.equal(removeDeadFunctions(desc, m), 2));
  assert.deepEqual(opt.fns.map(f => [f.name, f.meta.index]), [['f', 0], ['g', 1], ['k', 2], ['t', 3]]);
  assert.deepEqual(opt.meta.fnNames, ['f', 'g', 'k', 't']);
  assert.deepEqual((fnOf(opt, 'g').values() as V[]).filter(v => v.kind === 'call').map(v => v.attrs.func), [2]);
  assert.deepEqual([desc.funcs.length, desc.exports[0]!.index, desc.elems[0]!.init[0]![0]!.x], [4, 0, 3]);
  assert.deepEqual([...desc.names], [[0, 'n0'], [1, 'n1'], [2, 'n3'], [3, 'n4']]);
  // the table's function and the export stay reachable
  assert.deepEqual(outcome(opt, [2], 't'), [13]);
});

// ------------------------------------------------------------------ provenance

function inlineLoop() {
  // f(x, n): s = 0; for (i = 0; i < n; i++) s += k(x) * 2 + k(x) * 2 (k(x) = x + 7: inlined; the two products one
  // value after gvn; x + 7 invariant: hoisted by licm)
  const f: FnSpec = {
    name: 'f', params: ['i32', 'i32'], results: ['i32'],
    body: (b, x, n) => {
      const head = b.block('head'), body = b.block('body'), exit = b.block('exit');
      b.jump(head.to(b['i32.const'](0), b['i32.const'](0))).at(head);
      const [i, s] = typedParams(b, head, ['i32', 'i32']);
      b.br(b['i32.lt_s'](i, n), body.to(), exit.to()).at(body);
      const k = () => b['i32.mul'](b.call(x, { func: 1, ty: 'i32' }), b['i32.const'](2));
      const s1 = b['i32.add'](s, b['i32.add'](k(), k()));
      b.jump(head.to(b['i32.add'](i, b['i32.const'](1)), s1)).at(exit);
      b.ret(s);
    },
  };
  const k: FnSpec = { name: 'k', params: ['i32'], results: ['i32'], body: (b, x) => b.ret(b['i32.add'](x, b['i32.const'](7))) };
  return module(f, k);
}

const loopCalls = [[1, 0], [3, 4], [-5, 9]];

test('mid.standard.run: cleanup is nested callee-first or falls back to module order, each function finishes before the next', () => {
  for (const inline of [true, false]) {
    const events: string[] = [];
    differential(inlineLoop(), loopCalls, ir => tk.instrument([
      tk.instruments.skip(inline ? [] : ['inline']),
      { after(e) {
        const fn = e.target && 'name' in e.target ? e.target.name : 'module';
        events.push((e.parent?.name ?? '-') + '/' + fn + '/' + e.name + (e.name === 'licm' && e.changed ? '+' : ''));
      } },
    ], () => mid.standard.run(ir)));
    assert.deepEqual(events.slice(0, inline ? 5 : 4), inline ? [
      'inline/k/simplify', 'inline/k/tre', 'inline/f/simplify', 'inline/f/tre', '-/module/inline',
    ] : ['-/f/simplify', '-/f/tre', '-/k/simplify', '-/k/tre']);
    if (inline) assert.deepEqual(events.slice(5), [
      '-/f/gvn', '-/f/licm+', '-/f/gvn', '-/f/idiom', '-/f/promote', '-/f/unswitch', '-/f/sr', '-/f/simplify',
      '-/k/gvn', '-/k/licm', '-/k/idiom', '-/k/promote', '-/k/unswitch', '-/k/sr', '-/k/simplify',
    ]);
  }
});

test('provenance: mid.standard.run\'s changes name their passes (inline, simplify, gvn, licm), never "user"', () => {
  const mod = differential(inlineLoop(), loopCalls, m => mid.standard.run(m as any, { memoryUB: true }));
  const by = new Set(mod.log.filter(e => e.fn === 'f').map(e => e.by));
  for (const p of ['inline', 'simplify', 'gvn', 'licm']) assert.ok(by.has(p), `the log names ${p}: ${[...by].join(', ')}`);
  assert.ok(!by.has('user'), `nothing is the user's: ${[...by].join(', ')}`);
  const hist = (fnOf(mod).values() as V[]).flatMap(v => v.history());
  assert.ok(hist.some(h => h.startsWith('inline: ')), hist.join('; ')); // the callee's copy, placed by inline
  assert.ok(hist.includes('licm: moved to entry'), hist.join('; '));
  assert.ok(!hist.some(h => h === 'created by user' || h.startsWith('user:')), hist.join('; '));
});

// ------------------------------------------------------------------ tre

test('tre: X + f(args) becomes a loop with an accumulator; a call that is not last stays a call', () => {
  const fib = (name: string, index: number, extra: boolean): FnSpec => ({
    name, params: ['i32'], results: ['i32'],
    body: (b, k) => {
      const base = b.block('base'), rec = b.block('rec');
      b.br(b['i32.lt_u'](k, b['i32.const'](2)), base.to(), rec.to()).at(base);
      b.ret(k).at(rec);
      const a = b.call(b['i32.add'](k, b['i32.const'](-1)), { func: index, ty: 'i32' });
      const c = b.call(b['i32.add'](k, b['i32.const'](-2)), { func: index, ty: 'i32' });
      // a store after the second call: it is not in tail position
      if (extra) b['global.set'](c, { global: 1 });
      b.ret(b['i32.add'](a, c));
    },
  });
  // tri(n) = n == 0 ? 0 : n + tri(n - 1): the term added is the parameter, the iteration's own n
  const tri: FnSpec = {
    name: 'h', params: ['i32'], results: ['i32'],
    body: (b, n) => {
      const base = b.block('base'), rec = b.block('rec');
      b.br(b['i32.eqz'](n), base.to(), rec.to()).at(base);
      b.ret(b['i32.const'](0)).at(rec);
      b.ret(b['i32.add'](n, b.call(b['i32.add'](n, b['i32.const'](-1), { nsw: true }), { func: 2, ty: 'i32' })));
    },
  };
  const mod = module(fib('f', 0, false), fib('g', 1, true), tri);
  differential(mod, [[0], [1], [10], [100]], m => assert.equal(treFunction(m.fn('h') as any), true), 'h');
  const calls = [[0], [1], [2], [10], [20]];
  const opt = differential(mod, calls, m => {
    treFunction(m.fn('f') as any);
    simplifyFunction(m.fn('f') as any);
  });
  // one call per level, in the loop and in its first iteration, peeled: there k < 2 returns k itself
  const f = fnOf(opt);
  assert.equal(count(f, 'call'), 2);
  assert.ok((f.values() as V[]).some(v => v.kind === 'ret' && v.args[0] === f.params[0]));
  assert.ok((f.blocks as any[]).some(blk => (blk.preds as any[]).includes(blk) || (blk.preds as any[]).length > 1));
  const opt2 = differential(mod, calls, m => assert.equal(treFunction(m.fn('g') as any), false), 'g');
  assert.equal(count(fnOf(opt2, 'g'), 'call'), 2);
});

// ------------------------------------------------------------------ gvn

test('gvn: equal values merge keeping only common facts; loads merge only with nothing written between', () => {
  const mod = module({
    name: 'f', params: ['ptr', 'i32', 'i32'], results: ['i32', 'i32', 'i32', 'i32'],
    body: (b, p, x, y) => {
      const a1 = b['i32.add'](x, y, { nsw: true });
      const a2 = b['i32.add'](y, x);
      const l1 = b['i32.load'](p, { offset: 4, align: 2 });
      const l2 = b['i32.load'](p, { offset: 4, align: 2 });
      b['i32.store'](p, x, { offset: 4, align: 2 });
      const l3 = b['i32.load'](p, { offset: 4, align: 2 }); // x, forwarded from the store: not l1
      const l4 = b['i32.load'](p, { offset: 8, align: 2 }); // read after the store: not merged with a load before it
      b['i32.store'](p, y, { offset: 8, align: 2 });
      const l5 = b['i32.load'](p, { offset: 8, align: 2 });
      b.ret(b['i32.sub'](a1, a2), b['i32.sub'](l1, l2), b['i32.add'](l3, a2), b['i32.sub'](l4, l5));
    },
  });
  const calls = [[256, 1, 2], [256, 0x7fffffff, 1], [512, -5, 3]];
  const opt = differential(mod, calls, m => void gvnFunction(m.fn('f') as any));
  const f = fnOf(opt);
  const adds = (f.values() as V[]).filter(v => v.kind === 'i32.add');
  // the merged add lost its nsw: 0x7fffffff + 1 must still be a value
  assert.ok(adds.every(v => !v.attrs.nsw));
  // l1 (l2 merged into it) and l4 remain; l3 and l5 are the stored values
  assert.equal(count(f, 'i32.load'), 2);
});

test('gvn: a load is forwarded past stores to other objects, not past one that may touch it; narrow stores extend', () => {
  // A, B distinct static objects; p a pointer of unknown root
  const mod = module({
    name: 'f', params: ['i32', 'i32', 'ptr'], results: ['i32', 'i32', 'i32', 'i32'],
    body: (b, x, i, p) => {
      const A = b['global.addr']({ sym: 'A', addr: 1024, size: 64 });
      const B = b['global.addr']({ sym: 'B', addr: 2048, size: 64 });
      const at = (G: V) => b['ptr.add'](G, b['i32.shl'](b['i32.and'](i, b['i32.const'](7)), b['i32.const'](2)), { inbounds: true });
      b['i32.store8'](A, x, { offset: 0, align: 0 });
      b['i32.store'](B, x, { offset: 4, align: 2 }); // another object: A's byte survives
      const r1 = b['i32.load8_s'](A, { offset: 0, align: 0 }); // x's low byte, sign-extended
      b['i32.store'](A, b['i32.const'](5), { offset: 8, align: 2 });
      b['i32.store'](at(A), b['i32.const'](9), { offset: 0, align: 2 }); // A at an unknown index: may touch A+8
      const r2 = b['i32.load'](A, { offset: 8, align: 2 });
      b['i32.store'](A, b['i32.const'](6), { offset: 12, align: 2 });
      b['i32.store'](p, b['i32.const'](1), { offset: 0, align: 2 }); // unknown root: may be A
      const r3 = b['i32.load'](A, { offset: 12, align: 2 });
      const r4 = b['i32.load16_u'](B, { offset: 4, align: 1 }); // not forwarded: the store was 4 bytes
      b.ret(r1, r2, r3, r4);
    },
  });
  const calls = [[0x1ff, 2, 1024 + 12], [0x80, 3, 4096], [-1, 0, 2048 + 4], [0x7f, 2, 1024 + 8]];
  const opt = differential(mod, calls, m => void gvnFunction(m.fn('f') as any));
  const f = fnOf(opt);
  // r1 forwarded (an extend8_s of x); r2, r3, r4 still loads
  assert.equal(count(f, 'i32.load8_s'), 0);
  assert.equal(count(f, 'i32.extend8_s'), 1);
  assert.equal(count(f, 'i32.load') + count(f, 'i32.load16_u'), 3);
});

test('gvn: reads of the stack pointer are not merged across the frame and its slots, which move it (alloca)', () => {
  // QuickJS's JS_CallInternal: the stack pointer read at the entry (to restore it) and again after the frame's slots
  // (alloca's block goes below them) are different values; merged, alloca's block overlapped the frame
  const mod = module({
    name: 'f', params: ['i32'], results: ['i32'],
    body: (b, x) => {
      const sp0 = b['global.get']({ global: 0, ty: 'i32' });
      const fp = b['frame.enter']();
      const s = b['stack.slot'](fp, { size: 16, align: 8 });
      b['i32.store'](s, x, { offset: 0, align: 2 });
      const sp1 = b['global.get']({ global: 0, ty: 'i32' });
      const r = b['i32.add'](b['i32.sub'](sp0, sp1), b['i32.load'](s, { offset: 0, align: 2 }));
      b['frame.leave'](fp);
      const sp2 = b['global.get']({ global: 0, ty: 'i32' });
      b.ret(b['i32.add'](r, b['i32.sub'](sp2, sp0)));
    },
  });
  const opt = differential(mod, [[0], [5]], m => void gvnFunction(m.fn('f') as any));
  assert.equal(count(fnOf(opt), 'global.get'), 3);
});

// ------------------------------------------------------------------ licm

test('gvn: SIMD loads of one address merge only with the same shape and signedness (PR #16 review)', () => {
  const mod = module({
    name: 'f', params: ['ptr'], results: ['i32', 'i32'],
    body: (b, p) => {
      b['i32.store8'](p, b['i32.const'](0xff), { offset: 0, align: 0 });
      // the same eight bytes widened two ways: lane 0 is -1 signed and 255 unsigned
      const s = b['v128.load_extend'](p, { shape: 'i16x8', signed: true, offset: 0, align: 3 });
      const u = b['v128.load_extend'](p, { shape: 'i16x8', signed: false, offset: 0, align: 3 });
      const s2 = b['v128.load_extend'](p, { shape: 'i16x8', signed: true, offset: 0, align: 3 }); // merges with s
      const lane = (v: V) => b['v128.extract_lane'](v, { shape: 'i16x8', signed: true, lane: 0 });
      b.ret(b['i32.sub'](lane(u), lane(s)), b['i32.sub'](lane(s2), lane(s)));
    },
  });
  assert.deepEqual(outcome(mod, [256]), [256, 0]);
  const opt = differential(mod, [[256], [1024]], m => void gvnFunction(m.fn('f') as any));
  assert.equal(count(fnOf(opt), 'v128.load_extend'), 2);
});

test('licm: invariant values and loads leave the loop; a load the loop may overwrite stays', () => {
  // f(n, x): for i < n: s += A[2] * x + B[i & 3]; B[i & 3] = s  (A and B distinct static objects)
  const loop = (name: string, sameObject: boolean): FnSpec => ({
    name, params: ['i32', 'i32'], results: ['i32'],
    body: (b, n, x) => {
      const head = b.block('head'), exit = b.block('exit');
      const [i, s] = typedParams(b, head, ['i32', 'i32']);
      const [r] = typedParams(b, exit, ['i32']);
      const z = b['i32.const'](0);
      b.br(b['i32.lt_s'](z, n), head.to(z, z), exit.to(z)).at(head);
      const A = b['global.addr']({ sym: 'A', addr: 1024, size: 16 });
      const Bs = b['global.addr']({ sym: sameObject ? 'A' : 'B', addr: sameObject ? 1024 : 2048, size: 16 });
      const ax = b['i32.mul'](b['i32.load'](b['ptr.add'](A, b['i32.const'](8), { inbounds: true }), { offset: 0, align: 2 }), x);
      const bp = b['ptr.add'](Bs, b['i32.shl'](b['i32.and'](i, b['i32.const'](3)), b['i32.const'](2)), { inbounds: true });
      const s1 = b['i32.add'](s, b['i32.add'](ax, b['i32.load'](bp, { offset: 0, align: 2 })));
      b['i32.store'](bp, s1, { offset: 0, align: 2 });
      const i1 = b['i32.add'](i, b['i32.const'](1));
      b.br(b['i32.lt_s'](i1, n), head.to(i1, s1), exit.to(s1)).at(exit);
      b.ret(r);
    },
  });
  const mod = module(loop('f', false), loop('g', true));
  const calls = [[0, 3], [1, 3], [5, 7], [9, -2]];
  const hoisted = (name: string) => {
    const opt = differential(mod, calls, m => void licmFunction(m.fn(name) as any, { memoryUB: true }), name);
    const f = opt.fn(name) as any;
    const head = (f.blocks as any[]).find(blk => blk.name === 'head');
    return (head.values() as V[]).filter(v => v.kind === 'i32.mul' || (v.kind === 'i32.load' && v.args[0].kind === 'ptr.add' && v.args[0].args[1].kind === 'i32.const')).length;
  };
  // in f the load of A[2] and the multiplication leave the loop; in g the loop stores into A, so they stay
  assert.equal(hoisted('f'), 0);
  assert.equal(hoisted('g'), 2);
});

// ------------------------------------------------------------------ whole programs: static objects whose address does not escape

/** f(p, n): for i < n: p[i] = G[1] + i, the load of G[1] in the loop (with `escape`, G's address is first stored to p[0]) */
const storesThrough = (name: string, escape: boolean, callee: number | null = null): FnSpec => ({
  name, params: ['ptr', 'i32'], results: ['i32'],
  body: (b, p, n) => {
    const head = b.block('head'), exit = b.block('exit');
    const [i] = typedParams(b, head, ['i32']);
    const z = b['i32.const'](0);
    const G = b['global.addr']({ sym: 'G', addr: 2048, size: 16 });
    if (escape) b['i32.store'](p, b['ptr.toint'](G), { offset: 0, align: 2 });
    b.br(b['i32.lt_s'](z, n), head.to(z), exit.to()).at(head);
    const g1 = b['i32.load'](b['global.addr']({ sym: 'G', addr: 2048, size: 16 }), { offset: 4, align: 2 });
    b['i32.store'](b['ptr.add'](p, b['i32.shl'](i, b['i32.const'](2)), { inbounds: true }), b['i32.add'](g1, i), { offset: 0, align: 2 });
    if (callee !== null) b.call({ func: callee, ty: '' });
    const i1 = b['i32.add'](i, b['i32.const'](1));
    b.br(b['i32.lt_s'](i1, n), head.to(i1), exit.to()).at(exit);
    b.ret(b['i32.load'](b['global.addr']({ sym: 'G', addr: 2048, size: 16 }), { offset: 4, align: 2 }));
  },
});
/** the loads of G inside f's loop */
const loadsOfGInLoop = (f: any): number => {
  const body = new Set((tk.std.loops(f).all as any[]).flatMap(L => L.body));
  return (f.values() as V[]).filter(v => v.kind === 'i32.load' && body.has(v.block) && (v.args[0] as V).kind === 'global.addr').length;
};

test('whole program: a load of a static object whose address does not escape leaves a loop that stores through a pointer', () => {
  // two programs: in g's, G's address escapes (to p[0]), which makes every function of the program keep its loads
  const mods = { f: module(storesThrough('f', false)), g: module(storesThrough('g', true)) };
  const mod = mods.f;
  const run = (m: ReturnType<typeof module>, name: string, n: number) => {
    const ctx = runtime(m as any);
    ctx.mem0().dv.setUint32(2052, 77, true);
    return m.run(name, [2048, n], ctx); // p = &G: the loop writes over G[1] (UB in f, whose G does not escape; g is fine)
  };
  for (const [name, escape] of [['f', false], ['g', true]] as const) {
    const opt = mods[name].clone() as ReturnType<typeof module>;
    mid.standard.run(opt as any, { memoryUB: true, wholeProgram: { addressedInData: new Set() } });
    opt.apply(tk.seq(tk.std.verifySSA, verifyMid));
    assert.equal(loadsOfGInLoop(opt.fn(name)), escape ? 1 : 0, `${name}: the load of G[1] ${escape ? 'stays' : 'leaves'}`);
    if (escape) for (const n of [0, 1, 2, 5]) assert.deepEqual(run(opt, name, n), run(mods.g, name, n), `g(&G, ${n})`);
  }
  // without the whole-program rule, or with G's address in static data, it stays
  for (const opts of [{ memoryUB: true }, { memoryUB: true, wholeProgram: { addressedInData: new Set(['G']) } }]) {
    const opt = mod.clone() as ReturnType<typeof module>;
    mid.standard.run(opt as any, opts);
    assert.equal(loadsOfGInLoop(opt.fn('f')), 1);
  }
});

test('whole program: a call reaches a static object only when the callee (or its callees) stores to it by name', () => {
  // k0 stores to H, k1 calls k2, which stores to G; f calls k0 in its loop, g calls k1 (both noinline: kept as calls)
  const store = (name: string, sym: string, addr: number): FnSpec => ({
    name, params: [], results: [],
    body: b => {
      b['i32.store'](b['global.addr']({ sym, addr, size: 16 }), b['i32.const'](5), { offset: 4, align: 2 });
      b.ret();
    },
  });
  const mod = module(
    storesThrough('f', false, 2), storesThrough('g', false, 3), store('k0', 'H', 4096),
    { name: 'k1', params: [], results: [], body: b => (b.call({ func: 4, ty: '' }), b.ret()) },
    store('k2', 'G', 2048),
  );
  for (const k of ['k0', 'k1', 'k2']) (mod.fn(k) as any).meta.noinline = true;
  const opt = mod.clone() as ReturnType<typeof module>;
  mid.standard.run(opt as any, { memoryUB: true, wholeProgram: { addressedInData: new Set() } });
  opt.apply(tk.seq(tk.std.verifySSA, verifyMid));
  assert.equal(loadsOfGInLoop(opt.fn('f')), 0, 'f: k0 stores only to H');
  assert.equal(loadsOfGInLoop(opt.fn('g')), 1, 'g: k1 calls k2, which stores to G');
  const run = (m: ReturnType<typeof module>, n: number) => {
    const ctx = runtime(m as any);
    ctx.mem0().dv.setUint32(2052, 77, true);
    return [m.run('g', [8192, n], ctx), ctx.mem0().dv.getUint32(8192 + 4, true)];
  };
  for (const n of [0, 1, 3]) assert.deepEqual(run(opt, n), run(mod, n));
});

/** f(p, n): for i < n: { G[1] += p[i]; if (call) k(); } then return G[1] (with `escape`, G's address is stored to p[0] first) */
const sumsIntoG = (name: string, escape: boolean, callee: number | null): FnSpec => ({
  name, params: ['ptr', 'i32'], results: ['i32'],
  body: (b, p, n) => {
    const head = b.block('head'), exit = b.block('exit');
    const [i] = typedParams(b, head, ['i32']);
    const z = b['i32.const'](0);
    const G = () => b['global.addr']({ sym: 'G', addr: 2048, size: 16 });
    if (escape) b['i32.store'](p, b['ptr.toint'](G()), { offset: 0, align: 2 });
    b.br(b['i32.lt_s'](z, n), head.to(z), exit.to()).at(head);
    const x = b['i32.load'](b['ptr.add'](p, b['i32.shl'](i, b['i32.const'](2)), { inbounds: true }), { offset: 0, align: 2 });
    b['i32.store'](G(), b['i32.add'](b['i32.load'](G(), { offset: 4, align: 2 }), x), { offset: 4, align: 2 });
    if (callee !== null) b.call({ func: callee, ty: '' });
    const i1 = b['i32.add'](i, b['i32.const'](1));
    b.br(b['i32.lt_s'](i1, n), head.to(i1), exit.to()).at(exit);
    b.ret(b['i32.load'](G(), { offset: 4, align: 2 }));
  },
});
/** the accesses (loads and stores) of G inside f's loops */
const accessesOfGInLoop = (f: any): number => {
  const body = new Set((tk.std.loops(f).all as any[]).flatMap(L => L.body));
  return (f.values() as V[]).filter(v => /^i32\.(load|store)$/.test(v.kind) && body.has(v.block) && (v.args[0] as V).kind === 'global.addr').length;
};

test('promote: a word of a static object a loop loads and stores stays in a value; not when a call reads it or it escapes', () => {
  // f: no call; g: calls k0, which stores to H; h: calls k1, which reads G; e (a program of its own, since G's address
  // escapes program-wide): G's address is stored to p[0]
  const mod = module(
    sumsIntoG('f', false, null), sumsIntoG('g', false, 3), sumsIntoG('h', false, 4),
    { name: 'k0', params: [], results: [], body: b => (b['i32.store'](b['global.addr']({ sym: 'H', addr: 4096, size: 16 }), b['i32.const'](5), { offset: 0, align: 2 }), b.ret()) },
    {
      name: 'k1', params: [], results: [],
      body: b => {
        const v = b['i32.load'](b['global.addr']({ sym: 'G', addr: 2048, size: 16 }), { offset: 4, align: 2 });
        b['i32.store'](b['global.addr']({ sym: 'H', addr: 4096, size: 16 }), v, { offset: 4, align: 2 });
        b.ret();
      },
    },
  );
  for (const k of ['k0', 'k1']) (mod.fn(k) as any).meta.noinline = true;
  const modE = module(sumsIntoG('e', true, null));
  const want: Record<string, number> = { f: 0, g: 0, h: 2, e: 2 };
  const optimized = (m: ReturnType<typeof module>) => {
    const o = m.clone() as ReturnType<typeof module>;
    mid.standard.run(o as any, { memoryUB: true, wholeProgram: { addressedInData: new Set() } });
    o.apply(tk.seq(tk.std.verifySSA, verifyMid));
    return o;
  };
  const opt = optimized(mod), optE = optimized(modE);
  for (const [name, n] of Object.entries(want)) assert.equal(accessesOfGInLoop((name === 'e' ? optE : opt).fn(name)), n, `${name}: G's accesses in the loop`);
  // without the whole-program rule nothing is promoted
  const plain = mod.clone() as ReturnType<typeof module>;
  mid.standard.run(plain as any, { memoryUB: true });
  assert.equal(accessesOfGInLoop(plain.fn('f')), 2);
  const run = (m: ReturnType<typeof module>, name: string, n: number) => {
    const ctx = runtime(m as any);
    ctx.mem0().dv.setUint32(2052, 77, true);
    for (let k = 0; k < 6; k++) ctx.mem0().dv.setUint32(8192 + 4 * k, 3 * k + 1, true);
    const r = m.run(name, [8192, n], ctx);
    return [r, ctx.mem0().dv.getUint32(2052, true), ctx.mem0().dv.getUint32(4100, true)];
  };
  for (const name of Object.keys(want))
    for (const n of [0, 1, 4]) assert.deepEqual(run(name === 'e' ? optE : opt, name, n), run(name === 'e' ? modE : mod, name, n), `${name}(p, ${n})`);
});

test('idiom: a loop that stores one value at consecutive addresses becomes memory.fill; others stay loops', () => {
  // do { p[i] = v (store, width w, at `scale`); i++ } while (i < n), entered with i = a; kinds:
  //   b8: i32.store8 of v; z32: i32.store of 0 at p + i*4 + 8; s32: lt_s, i32.store of -1; n32: i32.store of 7 (not a
  //   splat: stays a loop); rd: also loads p[0] (stays)
  const kinds = { b8: ['i32.store8', 0, 'i32.lt_u'], z32: ['i32.store', 2, 'i32.lt_u'], s32: ['i32.store', 2, 'i32.lt_s'], n32: ['i32.store', 2, 'i32.lt_u'], rd: ['i32.store8', 0, 'i32.lt_u'] } as const;
  const specs = Object.entries(kinds).map(([name, [store, sh, lt]]): FnSpec => ({
    name, params: ['ptr', 'i32', 'i32', 'i32'], results: [],
    body: (b, p, a, n, v) => {
      const head = b.block('head'), exit = b.block('exit');
      const [i] = typedParams(b, head, ['i32']);
      b.jump(head.to(a)).at(head);
      const at = b['ptr.add'](p, sh ? b['i32.shl'](i, b['i32.const'](sh)) : i);
      const x = name === 'b8' ? v : name === 'z32' ? b['i32.const'](0) : name === 's32' ? b['i32.const'](-1) : name === 'n32' ? b['i32.const'](7) : b['i32.load8_u'](p, { offset: 0, align: 0 });
      b[store](at, x, { offset: name === 'z32' ? 8 : 0, align: sh });
      const i1 = b['i32.add'](i, b['i32.const'](1));
      b.br(b[lt](i1, n), head.to(i1), exit.to()).at(exit);
      b.ret();
    },
  }));
  const mod = module(...specs);
  const opt = mod.clone() as ReturnType<typeof module>;
  tk.instrument(tk.instruments.skip(['inline']), () => mid.standard.run(opt as any, { memoryUB: true }));
  opt.apply(tk.seq(tk.std.verifySSA, verifyMid));
  const fills = (name: string) => (opt.fn(name).values() as V[]).filter(v => v.kind === 'memory.fill').length;
  for (const [name, want] of [['b8', 1], ['z32', 1], ['s32', 1], ['n32', 0], ['rd', 0]] as const) assert.equal(fills(name), want, `${name}: memory.fill`);
  const run = (m: ReturnType<typeof module>, name: string, a: number, n: number) => {
    const ctx = runtime(m as any);
    for (let k = 0; k < 64; k++) ctx.mem0().dv.setUint8(4096 + k, 0xa0 + k);
    m.run(name, [4096, a, n, 0x1234], ctx);
    return Array.from({ length: 64 }, (_, k) => ctx.mem0().dv.getUint8(4096 + k));
  };
  for (const name of Object.keys(kinds))
    for (const [a, n] of [[0, 5], [2, 9], [3, 3], [4, 1], [0, 1]]) assert.deepEqual(run(opt, name, a, n), run(mod, name, a, n), `${name}(p, ${a}, ${n})`);
  // without memoryUB (a fill checks its range before it writes; the loop stores up to the fault) nothing changes
  const plain = mod.clone() as ReturnType<typeof module>;
  tk.instrument(tk.instruments.skip(['inline']), () => mid.standard.run(plain as any, {}));
  assert.equal((plain.fn('b8').values() as V[]).filter(v => v.kind === 'memory.fill').length, 0);
});

test('licm: a load inside a static object moves out of a block the loop does not always run; a load through a pointer does not', () => {
  // f(p, n): for i < n: if (i & 1) s += G[2] (g: s += p[2])
  const cond = (name: string, global: boolean): FnSpec => ({
    name, params: ['ptr', 'i32'], results: ['i32'],
    body: (b, p, n) => {
      const head = b.block('head'), t = b.block('t'), j = b.block('j'), exit = b.block('exit');
      const [i, acc] = typedParams(b, head, ['i32', 'i32']);
      const [a2] = typedParams(b, j, ['i32']);
      const [r] = typedParams(b, exit, ['i32']);
      const z = b['i32.const'](0);
      b.br(b['i32.lt_s'](z, n), head.to(z, z), exit.to(z)).at(head);
      b.br(b['i32.and'](i, b['i32.const'](1)), t.to(), j.to(acc)).at(t);
      const at = global ? b['global.addr']({ sym: 'G', addr: 2048, size: 16 }) : p;
      b.jump(j.to(b['i32.add'](acc, b['i32.load'](at, { offset: 8, align: 2 })))).at(j);
      const i1 = b['i32.add'](i, b['i32.const'](1));
      b.br(b['i32.lt_s'](i1, n), head.to(i1, a2), exit.to(a2)).at(exit);
      b.ret(r);
    },
  });
  const mod = module(cond('f', true), cond('g', false));
  const calls = [[2048, 0], [2048, 1], [2048, 6], [100000, 0]];
  for (const [name, moves] of [['f', true], ['g', false]] as const) {
    const opt = differential(mod, calls, m => void licmFunction(m.fn(name) as any, { memoryUB: true }), name);
    const f = opt.fn(name) as any;
    const body = new Set((tk.std.loops(f).all as any[]).flatMap(L => L.body));
    const inLoop = (f.values() as V[]).filter(v => v.kind === 'i32.load' && body.has(v.block)).length;
    assert.equal(inLoop, moves ? 0 : 1, name);
  }
});

test('unswitch: a loop that branches on an invariant condition becomes two loops without the branch', () => {
  // f(p, n, c): for i < n: if (c) p[i] = 1; else p[i] = 2
  const mod = module({
    name: 'f', params: ['ptr', 'i32', 'i32'], results: [],
    body: (b, p, n, c) => {
      const head = b.block('head'), t = b.block('t'), e = b.block('e'), j = b.block('j'), exit = b.block('exit');
      const [i] = typedParams(b, head, ['i32']);
      const z = b['i32.const'](0);
      b.br(b['i32.lt_s'](z, n), head.to(z), exit.to()).at(head);
      const at = b['ptr.add'](p, b['i32.shl'](i, b['i32.const'](2)), { inbounds: true });
      b.br(c, t.to(), e.to()).at(t);
      b['i32.store'](at, b['i32.const'](1), { offset: 0, align: 2 });
      b.jump(j.to()).at(e);
      b['i32.store'](at, b['i32.const'](2), { offset: 0, align: 2 });
      b.jump(j.to()).at(j);
      const i1 = b['i32.add'](i, b['i32.const'](1));
      b.br(b['i32.lt_s'](i1, n), head.to(i1), exit.to()).at(exit);
      b.ret();
    },
  });
  const opt = mod.clone() as ReturnType<typeof module>;
  const f = opt.fn('f') as any;
  assert.equal(unswitchFunction(f), 1);
  simplifyFunction(f);
  opt.apply(tk.seq(tk.std.verifySSA, verifyMid));
  const loops = tk.std.loops(f).all as any[];
  assert.equal(loops.length, 2);
  for (const L of loops) assert.ok(L.body.every((blk: any) => blk.terminator.kind !== 'br' || blk.terminator.args[0] !== f.params[2]), 'no branch on c in a loop');
  for (const [n, c] of [[0, 1], [3, 1], [3, 0], [5, 7]]) {
    const outs = [mod, opt].map(m => {
      const ctx = runtime(m as any);
      m.run('f', [4096, n, c], ctx);
      return Array.from({ length: 6 }, (_, k) => ctx.mem0().dv.getUint32(4096 + 4 * k, true));
    });
    assert.deepEqual(outs[1], outs[0], `f(p, ${n}, ${c})`);
  }
});

test('dead slots: a write that may trap stays unless memory is UB (PR #18 review)', () => {
  // f(src, n, i): a 4-byte slot nobody reads gets a copy from src, a fill of n bytes, and a store at slot + i; each can
  // trap in Wasm (src out of memory, n past the end, i far away), so without memoryUB the writes and the slot stay
  const mod = module({
    name: 'f', params: ['i32', 'i32', 'i32'], results: ['i32'],
    body: (b, src, n, i) => {
      const fp = b['frame.enter']();
      const sl = b['stack.slot'](fp, { size: 4, align: 4 });
      b['memory.copy'](sl, b['ptr.fromint'](src), b['i32.const'](4));
      b['memory.fill'](sl, b['i32.const'](0), n);
      b['i32.store'](b['ptr.add'](sl, i), b['i32.const'](1), { offset: 0, align: 2 });
      b['i32.store'](sl, b['i32.const'](2), { offset: 0, align: 2 }); // in bounds: may go
      b['frame.leave'](fp);
      b.ret(b['i32.const'](7));
    },
  });
  const calls = [[256, 4, 0], [0xfffffff0 | 0, 4, 0], [256, 0x7ffffff0, 0], [256, 4, 0x7ffffff0]];
  assert.deepEqual(calls.map(c => outcome(mod, c)).map(o => typeof o === 'string' && o.startsWith('trap')), [false, true, true, true]);
  const kept = fnOf(differential(mod, calls, m => void simplifyFunction(m.fn('f') as any)));
  assert.equal(count(kept, 'memory.copy') + count(kept, 'memory.fill'), 2);
  // with memory UB the program may not trap there, and the slot goes with its writes
  const gone = fnOf(differential(mod, calls.slice(0, 1), m => void simplifyFunction(m.fn('f') as any, { memoryUB: true })));
  assert.equal(count(gone, 'stack.slot'), 0);
});

test('gvn: narrow loads of a word store take its bytes; a slot then only written goes', () => {
  // f(x): a 4-byte slot s = x; return s[2] (u8) + s[1] (s8) * 256 + s[2..3] (u16) * 65536
  const mod = module({
    name: 'f', params: ['i32'], results: ['i32'],
    body: (b, x) => {
      const fp = b['frame.enter']();
      const sl = b['stack.slot'](fp, { size: 4, align: 4 });
      b['i32.store'](sl, x, { offset: 0, align: 2 });
      const r = b['i32.add'](b['i32.add'](b['i32.load8_u'](sl, { offset: 2, align: 0 }), b['i32.mul'](b['i32.load8_s'](sl, { offset: 1, align: 0 }), b['i32.const'](256))),
        b['i32.mul'](b['i32.load16_u'](sl, { offset: 2, align: 1 }), b['i32.const'](65536)));
      b['frame.leave'](fp);
      b.ret(r);
    },
  });
  const f = fnOf(differential(mod, ints.map(x => [x]), m => {
    gvnFunction(m.fn('f') as any);
    simplifyFunction(m.fn('f') as any);
  }));
  assert.equal(count(f, 'i32.load8_u') + count(f, 'i32.load8_s') + count(f, 'i32.load16_u'), 0, 'the loads read the stored word');
  assert.equal(count(f, 'stack.slot'), 0, 'the slot, only written, is gone');
});

// ------------------------------------------------------------------ sr

test('sr: a scan `do i++; while (v[i] < x)` walks a pointer; a loop that also compares i keeps its index', () => {
  // f(v, i, x): do i++ while (v[i] < x); return i * 1000 + v[i + 1]   — g: the same with `&& i < 40` in the condition
  const scan = (name: string, bounded: boolean): FnSpec => ({
    name, params: ['ptr', 'i32', 'i32'], results: ['i32'],
    body: (b, v, i0, x) => {
      const head = b.block('head'), exit = b.block('exit');
      const [i] = typedParams(b, head, ['i32']);
      const [r] = typedParams(b, exit, ['i32']);
      b.jump(head.to(i0)).at(head);
      const i1 = b['i32.add'](i, b['i32.const'](1));
      const at = (y: V) => b['ptr.add'](v, b['i32.shl'](y, b['i32.const'](2)), { inbounds: true });
      let c = b['i32.lt_u'](b['i32.load'](at(i1), { offset: 0, align: 2 }), x);
      if (bounded) c = b['i32.and'](c, b['i32.lt_s'](i1, b['i32.const'](40)));
      b.br(c, head.to(i1), exit.to(i1)).at(exit);
      b.ret(b['i32.add'](b['i32.mul'](r, b['i32.const'](1000)), b['i32.load'](at(b['i32.add'](r, b['i32.const'](1))), { offset: 0, align: 2 })));
    },
  });
  const mod = module(scan('f', false), scan('g', true));
  // memory at 1024: 0, 1, 2, … 63 (as words); the scans start below
  const calls = [[1024, -1, 5], [1024, 3, 20], [1024, 10, 0], [1024, -1, 1000]];
  const run = (m: ReturnType<typeof module>, name: string, args: unknown[]) => {
    const ctx = runtime(m as any);
    const { dv } = ctx.mem0();
    for (let k = 0; k < 64; k++) dv.setUint32(1024 + 4 * k, k, true);
    try {
      return m.run(name, args, ctx);
    } catch (e) {
      return e instanceof Trap ? `trap: ${e.message}` : e instanceof UBError ? 'UB' : (() => { throw e; })();
    }
  };
  for (const [name, walks] of [['f', true], ['g', false]] as const) {
    const opt = mod.clone() as ReturnType<typeof module>;
    const n = srFunction(opt.fn(name) as any, { lowestObject: 1024 });
    opt.apply(tk.seq(tk.std.verifySSA, verifyMid));
    assert.equal(n > 0, walks, name);
    for (const c of calls) {
      const before = run(mod, name, c);
      if (before !== 'UB') assert.deepEqual(run(opt, name, c), before, `${name}(${c})`);
    }
    if (walks) {
      // the loop's load reads the pointer the header carries, plus 4
      const head = (opt.fn(name) as any).blocks.find((blk: any) => blk.name === 'head');
      const load = (head.values() as V[]).find(v => v.kind === 'i32.load')!;
      assert.equal((load.args[0] as V).kind, 'ptr.add');
      assert.equal((load.args[0] as V).args[0]!.kind, 'arg');
    }
  }
});

test('simplify: `(j - 1) + 1` after a `do j--; while (…)` loop is not folded to the previous j (both would be live on the back edge)', () => {
  // f(v, j0, x): do j--; while (v[j] > x); return j + 1   — and g: the same sum in straight code folds
  const mod = module(
    {
      name: 'f', params: ['ptr', 'i32', 'i32'], results: ['i32'],
      body: (b, v, j0, x) => {
        const head = b.block('head'), exit = b.block('exit');
        const [j] = typedParams(b, head, ['i32']);
        b.jump(head.to(j0)).at(head);
        const j1 = b['i32.add'](j, b['i32.const'](-1));
        const at = b['ptr.add'](v, b['i32.shl'](j1, b['i32.const'](2)), { inbounds: true });
        b.br(b['i32.gt_u'](b['i32.load'](at, { offset: 0, align: 2 }), x), head.to(j1), exit.to()).at(exit);
        b.ret(b['i32.add'](j1, b['i32.const'](1)));
      },
    },
    {
      name: 'g', params: ['i32'], results: ['i32'],
      body: (b, x) => void b.ret(b['i32.add'](b['i32.add'](x, b['i32.const'](-1)), b['i32.const'](1))),
    },
  );
  const opt = mod.clone() as ReturnType<typeof module>;
  simplifyFunction(opt.fn('f') as any);
  simplifyFunction(opt.fn('g') as any);
  opt.apply(tk.seq(tk.std.verifySSA, verifyMid));
  const exit = (opt.fn('f') as any).blocks.find((blk: any) => blk.name === 'exit');
  const r = exit.terminator.args[0] as V;
  assert.equal(r.kind, 'i32.add');
  assert.notEqual((r.args[0] as V).kind, 'arg', 'the sum reads the loop\'s next j, not its previous one');
  assert.equal((opt.fn('g') as any).entry.terminator.args[0].kind, 'param');
});

// ------------------------------------------------------------------ selects

test('simplify: a diamond of a few pure values becomes selects; a branch with a hint stays', () => {
  const med = (name: string, hint: boolean): FnSpec => ({
    name, params: ['i32', 'i32', 'i32'], results: ['i32'],
    body: (b, x, y, z) => {
      const t = b.block('t'), e = b.block('e'), j = b.block('j');
      const [m] = typedParams(b, j, ['i32']);
      b.br(b['i32.lt_u'](x, y), t.to(), e.to(), ...(hint ? [1] : [])).at(t);
      b.jump(j.to(b.select(y, b.select(z, x, b['i32.lt_u'](x, z)), b['i32.lt_u'](y, z)))).at(e);
      b.jump(j.to(b.select(x, b.select(z, y, b['i32.lt_u'](y, z)), b['i32.lt_u'](x, z)))).at(j);
      b.ret(m);
    },
  });
  const mod = module(med('f', false), med('g', true));
  const calls = ints.slice(0, 8).flatMap(x => [[x, 5, 9], [9, x, 5], [5, 9, x]]);
  const f = fnOf(differential(mod, calls, m => void simplifyFunction(m.fn('f') as any)));
  assert.equal(f.blocks.length, 1);
  const g = fnOf(differential(mod, calls, m => void simplifyFunction(m.fn('g') as any), 'g'), 'g');
  assert.ok(g.blocks.length > 1);
});

test('simplify: a select round a loop stays a branch only when its condition reads the carried value', () => {
  // f(p, n): acc = 0; for i < n: acc <<= 1; if (p[i] & 1) acc |= 1        (huffbench: a select)
  // g(z, n): x = n * 7; for i < n: if (x >= z) x -= z                       (aha-mont64's modul64: a branch)
  const loop = (name: string, step: (b: AnyBuilder, a: V, i: V, k: V) => { c: V; no: V; yes: (b: AnyBuilder) => V }, init: (b: AnyBuilder, n: V) => V): FnSpec => ({
    name, params: ['i32', 'i32'], results: ['i32'],
    body: (b, k, n) => {
      const head = b.block('head'), t = b.block('t'), j = b.block('j'), exit = b.block('exit');
      const [i, a] = typedParams(b, head, ['i32', 'i32']);
      const [a2] = typedParams(b, j, ['i32']);
      const [r] = typedParams(b, exit, ['i32']);
      b.br(b['i32.lt_s'](b['i32.const'](0), n), head.to(b['i32.const'](0), init(b, n)), exit.to(b['i32.const'](0))).at(head);
      const s = step(b, a, i, k);
      b.br(s.c, t.to(), j.to(s.no)).at(t);
      b.jump(j.to(s.yes(b))).at(j);
      const i1 = b['i32.add'](i, b['i32.const'](1));
      b.br(b['i32.lt_s'](i1, n), head.to(i1, a2), exit.to(a2)).at(exit);
      b.ret(r);
    },
  });
  const mod = module(
    loop('f', (b, a, i, p) => {
      const no = b['i32.shl'](a, b['i32.const'](1));
      return { c: b['i32.and'](b['i32.load8_u'](b['i32.add'](p, i), { offset: 0, align: 0 }), b['i32.const'](1)), no, yes: bb => bb['i32.or'](no, bb['i32.const'](1)) };
    }, b => b['i32.const'](0)),
    loop('g', (b, x, _i, z) => ({ c: b['i32.ge_u'](x, z), no: x, yes: bb => bb['i32.sub'](x, z) }), (b, n) => b['i32.mul'](n, b['i32.const'](7))),
  );
  const calls = [[1024, 0], [1024, 5], [1024, 31], [3, 10], [100, 20], [7, 1]];
  const f = fnOf(differential(mod, calls, m => void simplifyFunction(m.fn('f') as any)));
  assert.equal(count(f, 'select'), 1, 'f: the data bit is a select');
  const g = fnOf(differential(mod, calls, m => void simplifyFunction(m.fn('g') as any), 'g'), 'g');
  assert.equal(count(g, 'select'), 0, 'g: the compare of x stays a branch');
});

// ------------------------------------------------------------------ random functions through the whole optimizer

/** a small deterministic generator (xorshift32) */
function rng(seed: number) {
  let s = seed | 1;
  return (n: number) => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) % n;
  };
}

/**
 * A random function f(a, b, c) of integer arithmetic (with rotates, divisions, selects and comparisons, some with
 * `nsw`), a diamond, a counted loop that loads and stores a static array, and a small callee that is inlined.
 */
function randomModule(seed: number) {
  const r = rng(seed);
  const OPS = ['i32.add', 'i32.sub', 'i32.mul', 'i32.and', 'i32.or', 'i32.xor', 'i32.shl', 'i32.shr_u', 'i32.shr_s', 'i32.rotl', 'i32.lt_s', 'i32.eq', 'i32.div_s', 'i32.rem_u'];
  const expr = (b: AnyBuilder, pool: V[], n: number): V => {
    for (let i = 0; i < n; i++) {
      const x = pool[r(pool.length)]!,
        y = r(4) === 0 ? b['i32.const']([0, 1, 2, 8, 31, 32, -1, 255][r(8)]!) : pool[r(pool.length)]!;
      const op = OPS[r(OPS.length)]!;
      let v: V;
      if (op === 'i32.div_s') v = b[op](x, r(2) ? b['i32.const']([2, 4, 8, -4][r(4)]!) : b['i32.or'](y, b['i32.const'](1)));
      else if (op === 'i32.add' && r(3) === 0) v = b[op](x, y, { nsw: true });
      else if (r(6) === 0) v = b['i32.or'](b['i32.shl'](x, y), b['i32.shr_u'](x, b['i32.sub'](b['i32.const'](32), y)));
      else if (r(8) === 0) v = b.select(x, y, b['i32.lt_u'](x, y));
      else v = b[op](x, y);
      pool.push(v);
    }
    return pool[pool.length - 1]!;
  };
  return module(
    {
      name: 'f', params: ['i32', 'i32', 'i32'], results: ['i32'],
      body: (b, a0, b0, c0) => {
        const pool = [a0, b0, c0];
        const G = b['global.addr']({ sym: 'G', addr: 1024, size: 64 });
        const cell = (x: V) => b['ptr.add'](G, b['i32.shl'](b['i32.and'](x, b['i32.const'](15)), b['i32.const'](2)), { inbounds: true });
        const escape = r(3) === 0;
        if (escape) b['i32.store'](cell(b['i32.const'](15)), b['ptr.toint'](cell(c0)), { offset: 0, align: 2 });
        b['i32.store'](cell(a0), b0, { offset: 0, align: 2 });
        expr(b, pool, 3 + r(4));
        // a diamond
        const t = b.block('t'), e = b.block('e'), j = b.block('j');
        const [m] = typedParams(b, j, ['i32']);
        b.br(expr(b, pool, 1), t.to(), e.to()).at(t);
        b.jump(j.to(expr(b, [...pool], 2 + r(3)))).at(e);
        b.jump(j.to(expr(b, [...pool], 1 + r(3)))).at(j);
        pool.push(m);
        // a counted loop of (c & 7) + 1 iterations
        const head = b.block('head'), exit = b.block('exit');
        const [i, s] = typedParams(b, head, ['i32', 'i32']);
        const [out] = typedParams(b, exit, ['i32']);
        const n = b['i32.add'](b['i32.and'](c0, b['i32.const'](7)), b['i32.const'](1));
        b.jump(head.to(b['i32.const'](0), m)).at(head);
        const inner = [...pool, i, s];
        const v = expr(b, inner, 2 + r(4));
        const ld0 = b['i32.load'](cell(a0), { offset: 0, align: 2 });
        if (r(2)) b['i32.store'](cell(r(2) ? i : b0), b['i32.add'](ld0, i), { offset: 0, align: 2 });
        const ld = b['i32.add'](ld0, b['i32.load'](cell(r(2) ? i : a0), { offset: 0, align: 2 }));
        const s1 = b['i32.add'](b['i32.xor'](s, v), ld);
        if (r(2)) b['i32.store'](cell(b['i32.add'](i, b['i32.const'](3))), s1, { offset: 0, align: 2 });
        // G's address escapes (stored as an integer, loaded back and stored through): no alias rule may then ignore it
        if (escape) b['i32.store'](b['ptr.fromint'](b['i32.load'](cell(b['i32.const'](15)), { offset: 0, align: 2 })), s1, { offset: 0, align: 2 });
        const s2 = r(2) ? b.call(s1, b0, { func: 1, ty: 'i32' }) : s1;
        const i1 = b['i32.add'](i, b['i32.const'](1));
        b.br(b['i32.lt_s'](i1, n), head.to(i1, s2), exit.to(s2)).at(exit);
        b.ret(b['i32.add'](out, b['i32.load'](cell(b0), { offset: 0, align: 2 })));
      },
    },
    {
      name: 'g', params: ['i32', 'i32'], results: ['i32'],
      body: (b, x, y) => b.ret(b['i32.add'](b['i32.rotl'](x, b['i32.const'](5)), b['i32.mul'](y, b['i32.const'](3)))),
    },
  );
}

test('the optimizer on random functions: the same results, traps and stores', () => {
  const n = Number(process.env['CTK_RANDOM_OPT'] ?? 150);
  const r = rng(99);
  let changed = 0;
  for (let seed = 1; seed <= n; seed++) {
    const mod = randomModule(seed * 7919);
    const calls = Array.from({ length: 8 }, () => [ints[r(ints.length)], ints[r(ints.length)], r(64) - 8]);
    // a whole program (as ctk-c's): G's address escapes only where the function lets it
    const opt = differential(mod, calls, m => mid.standard.run(m as any, { memoryUB: true, wholeProgram: { addressedInData: new Set() } }));
    if (opt.fn('f').values().length < mod.fn('f').values().length) changed++;
  }
  assert.ok(changed > n / 2, `the optimizer shrank ${changed} of ${n}`);
});

test('program declarations survive renumbering and serialization with an import and a table root', () => {
  const m = mid.program();
  m.importFunction('host', 'tick', [], []);
  const dead = m.declare('dead', [], []);
  const inc = m.declare('inc', ['i32'], ['i32']);
  const table = m.declare('identity', ['i32'], ['i32']);
  const entry = m.declare('entry', ['i32'], ['i32']);
  m.define(dead, b => b.ret());
  m.define(inc, (b, x) => b.ret(b['i32.add'](x, b['i32.const'](1))));
  m.define(table, (b, x) => b.ret(x));
  m.define(entry, (b, x) => {
    const c = new MidControl(b);
    const out = c.label('out', ['i32']);
    c.goto(out, b.call(x, { func: inc, ty: 'i32' }));
    c.ret(...c.bind(out));
  });
  m.tableIndex('identity');
  m.exportFunction('run', entry);
  const { module, ir } = m.finish();
  assert.equal(m.typeIndex(['ptr'], ['i32']), m.typeIndex(['i32'], ['i32']));
  assert.deepEqual(outcome(ir, [41], 'entry'), [42]);
  assert.equal(removeDeadFunctions(module, ir), 1);
  const back = readMid(writeMid(module, ir));
  for (const p of [{ module, ir }, back]) {
    p.ir.apply(tk.seq(tk.std.verifySSA, verifyMid));
    assert.deepEqual(p.ir.meta.fnNames, ['tick', 'inc', 'identity', 'entry']);
    assert.deepEqual(p.module.funcs, [1, 1, 1]);
    assert.deepEqual(p.ir.meta.funcTypes, [0, 1, 1, 1].map(i => p.module.types[i]));
    assert.equal(p.module.exports[0].index, 3);
    assert.equal(p.module.elems[0].init[0][0].x, 2);
    assert.deepEqual(outcome(p.ir, [41], 'entry'), [42]);
    assert.deepEqual(outcome(p.ir, [41], 'identity'), [41]);
  }
});

// ------------------------------------------- editable strategies and replay

test('Mid strategy: custom documented passes follow the enclosing condition and replacements run', () => {
  const visited: string[] = [], observed: MidObservation[] = [];
  const audit = tk.pass('audit').run(fn => { visited.push(fn.name); })
    .doc(({ fn }) => ({ summary: `inspect ${fn}` }));
  const fragment = (s: MidPlan) => s.steps().get('function/after-licm/gvn').before(audit);
  const plan = mid.standard.derive('inspect').use(fragment)
    .doc(({ params }) => ({ summary: String(params.maxCallee) }))
    .observe(e => observed.push(e));
  plan.steps().get('function/initial-gvn').replace('simplify').after('first', 'gvn');
  plan.steps().get('function/after-licm/gvn').disable();
  assert.equal(plan.steps().get('audit').help({ fn: 'f' }).summary, 'inspect f');
  assert.equal(plan.steps().get('audit').whenChanged, 'function/licm');
  assert.equal(plan.help().summary, String(plan.controls()[0].value));
  assert.equal(plan.steps().describe().find(s => s.id === 'audit')?.whenChanged, 'function/licm');
  assert.deepEqual(visited, []);
  differential(inlineLoop(), loopCalls, ir => plan.run(ir));
  assert.deepEqual(visited, ['f']);
  const event = (slot: string, fn = 'f') => observed.find(e => e.slot === slot && e.fn === fn)!;
  assert.equal(event('function/initial-gvn').name, 'simplify');
  assert.equal(event('first').name, 'gvn');
  assert.equal(event('function/licm').changed, true);
  assert.equal(event('audit', 'k').status, 'unchanged');
  assert.equal(event('function/after-licm/gvn').status, 'disabled');
  assert.equal(event('function/after-licm/gvn').changed, undefined);
  assert.throws(() => plan.steps().get('module/inline').after(audit), /cannot accept function passes/);
  assert.throws(() => plan.steps().get('function/licm').before(tk.pass('bad').module(() => {})), /function pass/);
  assert.throws(() => plan.steps().get('function/licm').after(audit), /duplicate step/);
  assert.throws(() => plan.steps().get('missing'), /no step/);
  assert.throws(() => plan.configure({ maxCallee: -1 }), /at least 0/);
});

test('Mid strategy: disabled and instrument-skipped parents differ from a false predicate', () => {
  for (const skip of [true, false]) {
    const events: MidObservation[] = [];
    const plan = mid.standard.derive('no-licm').doc({ summary: 'Keep entry numbering' });
    if (!skip) {
      plan.steps().get('function/licm').disable();
      plan.steps().get('module/inline').disable();
    }
    plan.observe(e => events.push(e));
    differential(inlineLoop(), loopCalls, ir => tk.instrument(tk.instruments.skip(skip ? ['inline', 'licm'] : []),
      () => plan.run(ir)));
    const states = (id: string) => events.filter(e => e.slot === id).map(e => e.status);
    const status = skip ? 'instrument-skipped' : 'disabled';
    assert.deepEqual(states('module/inline'), [status]);
    assert.deepEqual(states('cleanup/tre'), ['executed', 'executed']);
    assert.deepEqual(states('function/initial-gvn'), ['executed', 'executed']);
    assert.deepEqual(states('function/licm'), [status, status]);
    assert.deepEqual(states('function/after-licm/gvn'), ['parent-disabled', 'parent-disabled']);
  }
});

test('Mid replay: late edits reuse only cleanup, early edits invalidate it, every returned module is private', () => {
  const input = inlineLoop();
  let copies = 0;
  const owner = mid.replay(input, { wholeProgram: { addressedInData: new Set() } }, m => { copies++; return m.clone(); });
  const first = owner.run();
  assert.equal(first.executed, 2);
  assert.equal(copies, 2);
  assert.ok(Object.isFrozen(first.steps[0].evidence[0]));
  first.module.remove('f');
  const plan = mid.standard.derive('edit');
  plan.steps().get('function/after-licm/gvn').disable();
  const late = owner.run(plan);
  assert.equal(late.reused, 1);
  assert.equal(copies, 3);
  assert.equal(late.steps[0].evidence, first.steps[0].evidence);
  assert.equal(late.steps[1].evidence.find(e => e.slot === 'function/after-licm/gvn')?.status, 'disabled');
  const fresh = differential(input, loopCalls, m => plan.run(m));
  for (const args of loopCalls) assert.deepEqual(outcome(late.module, args), outcome(fresh, args));
  const early = owner.run(plan.configure({ maxCallee: 0 }));
  assert.equal(early.reused, 0);
  assert.equal(count(fnOf(early.module), 'call'), 2);
  const baseline = owner.run(mid.baseline);
  assert.equal(baseline.executed, 0);
  assert.equal(count(fnOf(baseline.module), 'call'), 2);
  assert.equal(count(fnOf(input), 'call'), 2);
  assert.equal(mid.replay(inlineLoop()).run(plan).reused, 0);
});

test('Mid observations attribute toolkit self time to individual occurrences, excluding nested cleanup', () => {
  const events: MidObservation[] = [];
  const timed: { name: string; ms: number }[] = [];
  const plan = mid.standard.derive('measure').observe(e => events.push(e));
  plan.steps().get('function/after-licm/gvn').disable();
  const input = inlineLoop();
  const costs = tk.instruments.time().groupBy(e => e.slot ?? e.name);
  tk.instrument([costs, { after(e) { timed.push({ name: e.name, ms: e.self }); } }], () => plan.run(input));
  assert.equal(costs.passes.get('module/inline')?.runs, 1);
  assert.equal(costs.passes.get('cleanup/simplify')?.runs, input.fns.length);
  const plain = tk.instruments.time().groupBy(e => e.slot ?? e.name);
  const copy = inlineLoop();
  tk.instrument(plain, () => mid.standard.run(copy));
  assert.ok(plain.passes.has('function/initial-gvn'));
  assert.ok(plain.passes.has('function/after-licm/gvn'));
  const executed = events.filter(e => e.status === 'executed');
  assert.ok(executed.some(e => e.slot === 'module/inline'));
  assert.ok(executed.some(e => e.slot === 'cleanup/simplify'));
  // Nested passes complete before their parent. Compare against the exact
  // clock readings of those invocations, without a wall-time tolerance.
  assert.deepEqual(executed.map(e => ({ name: e.name, ms: e.selfMs })), timed);
  for (const e of events) if (e.status !== 'executed') assert.equal(e.selfMs, undefined);
});

test('Mid replay: changing memory permissions creates a different owner and preserves Wasm traps', () => {
  const input = module({
    name: 'f', params: ['i32'], results: ['i32'],
    body: (b, a) => {
      b['i32.load'](b['ptr.fromint'](a), { offset: 0, align: 2 });
      b.ret(a);
    },
  });
  const wasm = mid.replay(input), c = mid.replay(input, { memoryUB: true });
  assert.equal(count(fnOf(c.run().module), 'i32.load'), 0);
  const late = mid.standard.derive('skip');
  late.steps().get('function/licm').disable();
  wasm.run();
  const edited = wasm.run(late);
  assert.equal(edited.reused, 1);
  assert.equal(count(fnOf(edited.module), 'i32.load'), 1);
  assert.match(String(outcome(edited.module, [65536])), /^trap:/);
});

test('the same occurrence fragment edits a plain pipeline and Mid without editing the presets', () => {
  const omit = (id: string) => (plan: { steps(): { get(id: string): { disable(): unknown } } }) =>
    plan.steps().get(id).disable();
  const id = 'function/licm';
  const plain = tk.pipeline('plain').step(id, tk.std.dce).seal();
  const edited = plain.derive('plain trial').use(omit(id));
  const plan = mid.standard.derive('Mid trial').use(omit(id)).configure({ maxCallee: 0 });
  assert.equal(edited.active().length, 0);
  assert.equal(plain.active().length, 1);
  assert.equal(plan.steps().get(id).enabled, false);
  assert.equal(mid.standard.steps().get(id).enabled, true);
  assert.throws(() => mid.standard.steps().get(id).disable());
  assert.throws(() => mid.standard.observe(() => {}));
  const next = plan.derive('restore');
  next.steps().get(id).enable().after('outside', 'gvn');
  const steps = next.steps().describe();
  const start = steps.findIndex(s => s.id === id);
  assert.deepEqual(steps.slice(start, start + 3).map(s => [s.id, s.whenChanged]), [
    [id, undefined], ['function/after-licm/gvn', id], ['outside', undefined],
  ]);
  assert.equal(next.controls()[0].value, 0);
  assert.equal(plan.steps().has('outside'), false);
  assert.equal(plan.steps().get(id).enabled, false);
  differential(inlineLoop(), loopCalls, ir => next.run(ir));
});

test('Mid binds guards once to frontend facts and invalidates replay on a changed cleanup guard', () => {
  const input = inlineLoop();
  let allow = false;
  const observed: MidObservation[] = [];
  const plan = mid.standard.derive('guarded').observe(e => observed.push(e));
  let guards = 0;
  plan.steps().get('cleanup/tre').when(facts => { guards++; return !!facts.memoryUB && allow; });
  const owner = mid.replay(input, { memoryUB: true });
  const first = owner.run(plan);
  assert.equal(first.reused, 0);
  assert.equal(guards, 1);
  assert.ok(observed.some(e => e.slot === 'cleanup/tre' && e.status === 'disabled'));
  assert.equal(owner.run(plan).reused, 1);
  allow = true;
  observed.length = 0;
  const next = owner.run(plan);
  assert.equal(guards, 3);
  assert.equal(next.reused, 0);
  assert.ok(observed.some(e => e.slot === 'cleanup/tre' && e.status === 'executed'));
  const fresh = differential(input, loopCalls, ir => plan.run(ir, { memoryUB: true }));
  for (const args of loopCalls) assert.deepEqual(outcome(next.module, args), outcome(fresh, args));
});
