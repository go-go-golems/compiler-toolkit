// mid's own ops and facts (design §4.2-§4.5): their evals, poison and UBError, the verifier, and the legalization to
// the Wasm subset, which must not change what a program without undefined behaviour computes.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue } from '@go-go-golems/compiler-toolkit';
import { MID_ONLY_OPS, Mid, OVERFLOW_OPS, POISON, SsaBuilder, Trap, UBError, checkParamFacts, legalizeMid, legalizeMidWith, midProblems, typedParams, verifyMid } from '@go-go-golems/ctk-mid';
import type { MidGlobal, MidRuntime, MidType, ModuleMeta, ParamFacts } from '@go-go-golems/ctk-mid';

/** a runtime with one page of memory and global 0 as the stack pointer, at 32768 */
function runtime(pages = 1): MidRuntime & { globals: MidGlobal[] } {
  const buf = new ArrayBuffer(pages * 65536);
  const u8 = new Uint8Array(buf),
    dv = new DataView(buf);
  const globals: MidGlobal[] = [{ value: 32768 }, { value: 0 }];
  const fail = () => {
    throw new Error('not in this test');
  };
  return {
    mem0: () => ({
      u8,
      dv,
      size: buf.byteLength,
      pages,
      grow: () => -1,
      fill: (d: number, x: number, n: number) => void u8.fill(x, d, d + n),
      copyWithin: (d: number, s: number, n: number) => void u8.copyWithin(d, s, s + n),
    }),
    strictBounds: false,
    globals,
    stackPointer: globals[0],
    tables: [],
    funcs: [],
    call: fail,
    callIndirect: fail,
    memoryInit: fail,
    dataDrop: fail,
    tableInit: fail,
    elemDrop: fail,
    tableCopy: fail,
  };
}

const META: ModuleMeta = {
  fnNames: ['f', 'g'],
  funcTypes: [
    { params: ['i32', 'i32'], results: ['i32'] },
    { params: [], results: [] },
  ],
  types: [],
  imports: 0,
  globals: [
    { type: 'i32', mutable: true },
    { type: 'i32', mutable: true },
  ],
  tables: [],
  stackPointer: 0,
};

/** a module with one function `f`, built by `body` */
function fn1(params: MidType[], results: MidType[], body: (b: AnyBuilder, ...ps: AnyValue[]) => void, paramFacts?: (ParamFacts | undefined)[]) {
  const mod = Mid.module();
  const f = mod.fn('f', params.map(() => null), (b, ...ps) => body(b as unknown as AnyBuilder, ...(ps as AnyValue[])));
  Object.assign(f.meta, { index: 0, params, results, ...(paramFacts ? { paramFacts } : {}) });
  Object.assign(mod.meta, META);
  f.apply(tk.std.verifySSA);
  return { mod, f };
}
const run = (mod: { run(n: string, a: unknown[], c: unknown): unknown }, args: unknown[], ctx = runtime()) => mod.run('f', args, ctx);

test('ptr.add, ptr.fromint and ptr.toint: the arithmetic of i32, and loads and stores take a ptr', () => {
  const { mod } = fn1(['ptr', 'i32'], ['i32'], (b, p, i) => {
    const q = b['ptr.add'](p, i);
    b['i32.store'](q, b['i32.const'](77), { offset: 4, align: 2 });
    const r = b['i32.load'](b['ptr.fromint'](b['ptr.toint'](q)), { offset: 4, align: 2 });
    b.ret(b['i32.add'](r, b['ptr.toint'](q)));
  });
  assert.deepEqual(run(mod, [100, 8]), [77 + 108]);
  assert.deepEqual(run(mod, [100, -8]), [77 + 92]);
});

test('global.addr and func.addr are their address and table index', () => {
  const { mod } = fn1([], ['i32'], b => {
    const g = b['global.addr']({ sym: 'buf', addr: 1024, size: 16 });
    const fp = b['func.addr']({ func: 1, index: 3 });
    b.ret(b['i32.add'](b['ptr.toint'](g), b['ptr.toint'](fp)));
  });
  assert.deepEqual(run(mod, []), [1027]);
});

test('nsw, nuw and exact: a violated fact is POISON', () => {
  const cases: [string, unknown, unknown, Record<string, boolean>, boolean][] = [
    ['i32.add', 0x7fffffff, 1, { nsw: true }, true],
    ['i32.add', 0x7fffffff, 1, { nuw: true }, false],
    ['i32.add', -1, 1, { nuw: true }, true],
    ['i32.add', -1, 1, { nsw: true }, false],
    ['i32.sub', -0x80000000, 1, { nsw: true }, true],
    ['i32.sub', 0, 1, { nuw: true }, true],
    ['i32.sub', 5, 3, { nsw: true, nuw: true }, false],
    ['i32.mul', 0x10000, 0x8000, { nsw: true }, true],
    ['i32.mul', 0x10000, 0x7fff, { nsw: true }, false],
    ['i32.mul', -1, 2, { nuw: true }, true],
    ['i32.mul', 0x7fffffff, 0x7fffffff, { nsw: true }, true],
    ['i32.shl', 0x40000000, 1, { nsw: true }, true],
    ['i32.shl', 0x40000000, 1, { nuw: true }, false],
    ['i32.shl', -1, 31, { nsw: true }, false],
    ['i32.shl', -1, 1, { nuw: true }, true],
    ['i64.add', 0x7fffffffffffffffn, 1n, { nsw: true }, true],
    ['i64.add', -1n, 1n, { nuw: true }, true],
    ['i64.sub', 1n, 2n, { nuw: true }, true],
    ['i64.mul', 0x100000000n, 0x80000000n, { nsw: true }, true],
    ['i64.mul', 0x100000000n, 0x7fffffffn, { nsw: true }, false],
    ['i64.shl', 1n, 63n, { nsw: true }, true],
    ['i64.shl', 1n, 63n, { nuw: true }, false],
    ['i32.div_s', 7, 2, { exact: true }, true],
    ['i32.div_s', -8, 2, { exact: true }, false],
    ['i32.div_u', -2, 2, { exact: true }, false],
    ['i32.div_u', -1, 2, { exact: true }, true],
    ['i32.shr_s', -4, 2, { exact: true }, false],
    ['i32.shr_s', -3, 1, { exact: true }, true],
    ['i32.shr_u', 0x80000000 | 0, 31, { exact: true }, false],
    ['i32.shr_u', 3, 33, { exact: true }, true],
    ['i64.div_s', 9n, 3n, { exact: true }, false],
    ['i64.div_u', -1n, 2n, { exact: true }, true],
    ['i64.shr_u', 6n, 1n, { exact: true }, false],
    ['i64.shr_s', 6n, 2n, { exact: true }, true],
  ];
  for (const [op, a, c, facts, poison] of cases) {
    const ty = op.slice(0, 3) as MidType;
    const { mod } = fn1([ty, ty], [ty], (b, x, y) => {
      const v = b[op](x, y, facts);
      // returning POISON is undefined behaviour: select between the value and a constant on whether it is poison
      // cannot be written in the IR, so compare the eval with and without the facts instead
      b.ret(v);
    });
    const plain = fn1([ty, ty], [ty], (b, x, y) => b.ret(b[op](x, y))).mod;
    if (poison) assert.throws(() => run(mod, [a, c]), UBError, `${op} ${String(a)}, ${String(c)} ${JSON.stringify(facts)}`);
    else assert.deepEqual(run(mod, [a, c]), run(plain, [a, c]), `${op} ${String(a)}, ${String(c)} ${JSON.stringify(facts)}`);
  }
});

test('POISON flows through pure ops, select and edges, and is undefined behaviour at a branch, a store, a call or a return', () => {
  // f(x, c): y = x + 1 {nsw}; z = y * 2; w = select(z, 5, c); then use w or z in a way that varies by the test
  const make = (use: 'ret-w' | 'ret-z' | 'branch' | 'store' | 'edge' | 'call') =>
    fn1(['i32', 'i32'], ['i32'], (b, x, c) => {
      const y = b['i32.add'](x, b['i32.const'](1), { nsw: true });
      const z = b['i32.mul'](y, b['i32.const'](2));
      const w = b.select(z, b['i32.const'](5), c);
      if (use === 'ret-w') b.ret(w);
      else if (use === 'ret-z') b.ret(z);
      else if (use === 'store') {
        b['i32.store'](b['i32.const'](0), z, { offset: 0, align: 2 });
        b.ret(b['i32.const'](0));
      } else if (use === 'call') {
        b.call(z, b['i32.const'](0), { func: 0, ty: 'i32' });
        b.ret(b['i32.const'](0));
      } else {
        const t = b.block('t'),
          e = b.block('e');
        const [p] = typedParams(b, t, ['i32']);
        if (use === 'branch') b.br(z, t.to(c), e.to());
        else b.br(c, t.to(z), e.to());
        b.at(t).ret(p);
        b.at(e).ret(b['i32.const'](-1));
      }
    }).mod;
  const MAX = 0x7fffffff;
  assert.deepEqual(run(make('ret-w'), [MAX, 0]), [5], 'select takes the other operand: no UB');
  assert.throws(() => run(make('ret-w'), [MAX, 1]), UBError);
  assert.throws(() => run(make('ret-z'), [MAX, 0]), UBError);
  assert.deepEqual(run(make('ret-z'), [3, 0]), [8]);
  assert.throws(() => run(make('branch'), [MAX, 0]), UBError);
  assert.throws(() => run(make('store'), [MAX, 0]), UBError);
  assert.throws(() => run(make('call'), [MAX, 0]), UBError);
  assert.deepEqual(run(make('edge'), [MAX, 0]), [-1], 'an edge not taken carries nothing');
  assert.throws(() => run(make('edge'), [MAX, 1]), UBError, 'poison through a block parameter, returned');
});

test('inbounds: inside a static object or one past its end; outside is POISON; an unknown base is not checked', () => {
  const make = (base: 'global' | 'param') =>
    fn1(['ptr', 'i32'], ['i32'], (b, p, i) => {
      const g = base === 'global' ? b['global.addr']({ sym: 'a', addr: 256, size: 16 }) : p;
      const q = b['ptr.add'](g, i, { inbounds: true });
      b.ret(b['ptr.toint'](q));
    }).mod;
  assert.deepEqual(run(make('global'), [0, 0]), [256]);
  assert.deepEqual(run(make('global'), [0, 16]), [272], 'one past the end');
  assert.throws(() => run(make('global'), [0, 17]), UBError);
  assert.throws(() => run(make('global'), [0, -1]), UBError);
  assert.deepEqual(run(make('param'), [5000, 1 << 20]), [5000 + (1 << 20)], 'a base in no known object');
  // a base inside the object: the bound is the object's, not the base's
  const inner = fn1([], ['i32'], b => {
    const g = b['global.addr']({ sym: 'a', addr: 256, size: 16 });
    const q = b['ptr.add'](b['ptr.add'](g, b['i32.const'](12), { inbounds: true }), b['i32.const'](-12), { inbounds: true });
    const r = b['ptr.add'](q, b['i32.const'](20), { inbounds: true });
    b.ret(b['ptr.toint'](r));
  }).mod;
  assert.throws(() => run(inner, []), UBError);
});

test('nuw on ptr.add: an unsigned wrap is POISON', () => {
  const { mod } = fn1(['ptr', 'i32'], ['i32'], (b, p, i) => b.ret(b['ptr.toint'](b['ptr.add'](p, i, { nuw: true }))));
  assert.deepEqual(run(mod, [100, 4]), [104]);
  assert.throws(() => run(mod, [100, -4]), UBError);
});

test('frames: slots below the stack pointer, given back by frame.leave; inbounds holds per slot', () => {
  // f(i): a frame with an 8-byte and a 4-byte slot; store through a[i] (inbounds), read it back
  const { mod } = fn1(['i32'], ['i32'], (b, i) => {
    const fp = b['frame.enter']();
    const a = b['stack.slot'](fp, { size: 8, align: 8 });
    const c = b['stack.slot'](fp, { size: 4, align: 4 });
    b['i32.store'](c, b['i32.const'](9), { offset: 0, align: 2 });
    const q = b['ptr.add'](a, b['i32.shl'](i, b['i32.const'](2)), { inbounds: true });
    b['i32.store'](q, b['i32.const'](40), { offset: 0, align: 2 });
    const r = b['i32.add'](b['i32.load'](q, { offset: 0, align: 2 }), b['i32.load'](c, { offset: 0, align: 2 }));
    b['frame.leave'](fp);
    b.ret(r);
  });
  const ctx = runtime();
  assert.deepEqual(mod.run('f', [1], ctx), [49]);
  assert.equal(ctx.stackPointer!.value, 32768, 'frame.leave gave the frame back');
  assert.deepEqual(mod.run('f', [2], runtime()), [49], 'a[2] is one past the end of the 8-byte slot');
  assert.throws(() => mod.run('f', [3], runtime()), UBError, 'a[3] is past the 8-byte slot');
});

test('nontrap: an access that would trap is undefined behaviour; without the fact it traps', () => {
  const make = (nontrap: boolean) => fn1(['i32'], ['i32'], (b, p) => b.ret(b['i32.load'](p, { offset: 0, align: 2, ...(nontrap ? { nontrap } : {}) }))).mod;
  assert.deepEqual(run(make(true), [0]), [0]);
  assert.throws(() => run(make(true), [65535]), UBError);
  assert.throws(() => run(make(false), [65535]), Trap);
});

test('parameter facts: nonnull and deref are checked on entry', () => {
  const ctx = runtime();
  const facts: ParamFacts[] = [{ nonnull: true, deref: 8 }];
  checkParamFacts('f', facts, [16], ctx);
  assert.throws(() => checkParamFacts('f', facts, [0], ctx), UBError);
  assert.throws(() => checkParamFacts('f', facts, [65532], ctx), UBError);
  checkParamFacts('f', [{ noalias: true }], [0], ctx);
});

test('the verifier: types, frames and facts', () => {
  const ok = fn1(['ptr'], ['i32'], (b, p) => b.ret(b['i32.load'](b['ptr.add'](p, b['i32.const'](4)), { offset: 0, align: 2 })), [{ nonnull: true }]);
  assert.deepEqual(midProblems(ok.f), []);
  ok.f.apply(verifyMid);
  const bad = fn1(['ptr', 'i32'], ['ptr'], (b, p, i) => {
    const fp = b['frame.enter']();
    b['stack.slot'](p, { size: 4, align: 3 });
    const s = b['i32.add'](p, i); // a ptr where an i32 belongs
    b['frame.leave'](fp);
    b.ret(s);
  }, [undefined, { deref: 0 }]);
  const problems = midProblems(bad.f);
  const has = (re: RegExp) => assert.ok(problems.some(p => re.test(p)), `no problem matching ${re} in:\n${problems.join('\n')}`);
  has(/stack\.slot.*not a frame\.enter/);
  has(/align 3 is not a power of 2/);
  has(/i32\.add.*operand 0 is ptr, expected i32/);
  has(/returns \[i32\], the function returns \[ptr\]/);
  has(/paramFacts\[1\]: parameter 1 is i32/);
  has(/deref 0 is not a positive integer/);
  assert.throws(() => bad.f.apply(verifyMid), /verify-mid: f: \d+ problems/);
});

/** the running example's shape: pointers, a frame, symbols, facts; f(p, n) sums p[0..n) into a slot, adds a global */
function example() {
  return fn1(['ptr', 'i32'], ['i32'], (b, p, n) => {
    const fp = b['frame.enter']();
    const acc = b['stack.slot'](fp, { size: 4, align: 4 });
    const big = b['stack.slot'](fp, { size: 64, align: 32 });
    const unused = b['stack.slot'](fp, { size: 4, align: 4 });
    void unused;
    b['i32.store'](acc, b['i32.const'](0), { offset: 0, align: 2, volatile: true });
    b['i32.store'](big, b['i32.const'](3), { offset: 60, align: 2 });
    const head = b.block('head'),
      body = b.block('body'),
      exit = b.block('exit');
    const [i] = typedParams(b, head, ['i32']);
    b.jump(head.to(b['i32.const'](0)));
    b.at(head).br(b['i32.lt_s'](i, n), body.to(), exit.to());
    b.at(body);
    const q = b['ptr.add'](p, b['i32.shl'](i, b['i32.const'](2), { nsw: true }), { inbounds: true });
    const x = b['i32.load'](q, { offset: 0, align: 2, nontrap: true });
    b['i32.store'](acc, b['i32.add'](b['i32.load'](acc, { offset: 0, align: 2 }), x, { nsw: true }), { offset: 0, align: 2 });
    b.jump(head.to(b['i32.add'](i, b['i32.const'](1), { nsw: true, nuw: true })));
    b.at(exit);
    const g = b['global.addr']({ sym: 'k', addr: 512, size: 4 });
    const r = b['i32.add'](b['i32.load'](acc, { offset: 0, align: 2 }), b['i32.load'](g, { offset: 0, align: 2 }));
    const r2 = b['i32.add'](r, b['i32.load'](big, { offset: 60, align: 2 }));
    const r3 = b['i32.add'](r2, b['ptr.toint'](b['func.addr']({ func: 1, index: 7 })));
    b['frame.leave'](fp);
    b.ret(r3);
  }, [{ nonnull: true, deref: 4 }]);
}

test('legalizeMid: the Wasm subset, the same results, and the frame given back', () => {
  const inputs = (ctx: MidRuntime) => {
    const dv = ctx.mem0().dv;
    for (let k = 0; k < 8; k++) dv.setInt32(1000 + 4 * k, k * k, true);
    dv.setInt32(512, 100, true);
    return ctx;
  };
  const before = example();
  const want = before.mod.run('f', [1000, 8], inputs(runtime()));
  assert.deepEqual(want, [140 + 100 + 3 + 7]);
  const after = example();
  after.mod.apply(legalizeMid);
  after.f.apply(tk.std.verifySSA);
  after.f.apply(verifyMid);
  const left = (after.f.values() as AnyValue[]).filter(v => MID_ONLY_OPS.has(v.kind) || v.type === 'ptr');
  assert.deepEqual(left.map(v => v.ref), [], 'no mid-only op and no ptr remains');
  assert.ok(!(after.f.values() as AnyValue[]).some(v => v.attrs.nsw || v.attrs.inbounds || v.attrs.volatile || v.attrs.nontrap), 'facts dropped');
  assert.deepEqual(after.f.meta.params, ['i32', 'i32']);
  assert.equal(after.f.meta.paramFacts, undefined);
  const ctx = inputs(runtime());
  assert.deepEqual(after.mod.run('f', [1000, 8], ctx), want);
  assert.equal(ctx.stackPointer!.value, 32768, 'the legalized frame is given back');
  // the over-aligned slot is aligned in the legalized frame too
  const subs = (after.f.values() as AnyValue[]).filter(v => v.is('i32.and'));
  assert.equal(subs.length, 1, 'the frame pointer is realigned for the 32-byte slot');
});

test('the SSA builder gives a ptr variable the null pointer as its zero', () => {
  const mod = Mid.module();
  const f = mod.fn('f', [], b0 => {
    const b = b0 as unknown as AnyBuilder;
    const ssa = new SsaBuilder(b, ['ptr']);
    b.ret(b['ptr.toint'](ssa.readVar(0, ssa.entry)));
  });
  Object.assign(f.meta, { index: 0, params: [], results: ['i32'] });
  Object.assign(mod.meta, META);
  f.apply(verifyMid);
  assert.deepEqual(mod.run('f', [], runtime()), [0]);
  assert.equal(POISON.toString(), 'Symbol(poison)');
});

// ------------------------------------------------------------------ overflow predicates

const I32_EDGES = [0, 1, -1, 2, -2, 3, 46341, -46341, 65535, 65536, -65536, 0x3fffffff, 0x40000000, -0x40000000, 0x7ffffffe, 0x7fffffff, -0x7fffffff, -0x80000000];
const EXACT: Record<string, (x: bigint, y: bigint) => bigint> = {
  'i32.add_overflow': (x, y) => x + y,
  'i32.sub_overflow': (x, y) => x - y,
  'i32.mul_overflow': (x, y) => x * y,
};
const outside = (r: bigint) => +(r < -(2n ** 31n) || r > 2n ** 31n - 1n);
const first = (mod: Parameters<typeof run>[0], args: number[]) => (run(mod, args) as number[])[0];

test('the overflow predicates are 1 exactly when the exact result is outside int32', () => {
  for (const op of OVERFLOW_OPS) {
    const { mod } = fn1(['i32', 'i32'], ['i32'], (b, x, y) => b.ret(b[op](x, y)));
    for (const x of I32_EDGES)
      for (const y of I32_EDGES) assert.equal(first(mod, [x, y]), outside(EXACT[op](BigInt(x), BigInt(y))), `${op} ${x} ${y}`);
  }
});

test('legalizeMid expands the overflow predicates; with overflow: branches it keeps those that only branch', () => {
  // f(x, y, k): op k's predicate as a value (returned), and each op's predicate as a branch condition
  const build = () =>
    fn1(['i32', 'i32'], ['i32'], (b, x, y) => {
      let acc = b['i32.const'](0);
      for (const [k, op] of [...OVERFLOW_OPS].entries()) {
        const plain = b[op.replace('_overflow', '')](x, y); // the checked op's result, before its predicate
        const over = b.block(`over${k}`), ok = b.block(`ok${k}`);
        b.br(b[op](x, y), over.to(), ok.to());
        b.at(over).ret(b['i32.const'](-1 - k));
        b.at(ok);
        acc = b['i32.add'](acc, b['i32.add'](plain, b[op](y, x))); // a predicate as a value: always expanded
      }
      b.ret(acc);
    });
  const want = (() => {
    const { mod } = build();
    return I32_EDGES.flatMap(x => I32_EDGES.map(y => first(mod, [x, y])));
  })();
  for (const opts of [undefined, { overflow: 'branches' as const }]) {
    const { mod, f } = build();
    mod.apply(opts ? legalizeMidWith(opts) : legalizeMid);
    f.apply(tk.std.verifySSA);
    f.apply(verifyMid);
    const kept = (f.values() as AnyValue[]).filter(v => OVERFLOW_OPS.has(v.kind));
    assert.deepEqual(kept.map(v => v.kind), opts ? [...OVERFLOW_OPS] : [], 'kept: exactly the branch conditions');
    assert.ok(kept.every(v => v.uses.length === 1 && v.uses[0].kind === 'br'));
    assert.deepEqual(I32_EDGES.flatMap(x => I32_EDGES.map(y => first(mod, [x, y]))), want);
    // an expansion reuses the plain op its block computed before it: one i32.add per x + y, not two
    const adds = (f.values() as AnyValue[]).filter(v => v.is('i32.add') && v.args[0] === f.params[0] && v.args[1] === f.params[1]);
    assert.equal(adds.length, 1);
  }
});

