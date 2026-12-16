// keepGcRoots's precise mode (CTK-JS-005 design-doc/01 §5.3, §7.1): roots on a root stack, reloaded after each call that
// may collect. The programs here run against a mock moving collector, `collect`, written in mid: it moves the cell of
// every root on the root stack to the other half of a toy heap, poisons the old cell and updates the root. A program
// that reads its cells after a collection computes the right result with the pass and reads the poison without it,
// which is what makes these tests of the pass.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue } from '@go-go-golems/compiler-toolkit';
import { GC_ROOT, Mid, MidControl, ROOT_SLOT_BYTES, emitTraceRange, mid, keepCollectorsCalled, keepGcRoots, typedParams, verifyMid } from '@go-go-golems/ctk-mid';
import type { MidGlobal, MidRuntime, MidType, ModuleMeta } from '@go-go-golems/ctk-mid';

type V = AnyValue;
type B = AnyBuilder & Record<string, any>;

// memory: the root stack at [1024, 4096), the toy heap's two halves at [8192, 12288) and [12288, 16384)
const ROOT_STACK = 1024;
const ROOT_LIMIT = 4096;
const HALF = 4096;
const HEAP = 8192;
const POISON = 0xdeadn;
// globals: 0 top (the next free cell), 1 root_sp, 2 root_limit, 3 overflows (the overflow function counts)
// 4 stale: words below the top a collection found neither zero nor in the current half (the contract says none)
const G = { top: 0, sp: 1, limit: 2, overflows: 3, stale: 4 };

function runtime(mod: ReturnType<typeof module>, limit = ROOT_LIMIT): MidRuntime & { globals: MidGlobal[] } {
  const { fnNames } = mod.meta as ModuleMeta;
  const buf = new ArrayBuffer(65536);
  const u8 = new Uint8Array(buf);
  const dv = new DataView(buf);
  const globals: MidGlobal[] = [{ value: HEAP }, { value: ROOT_STACK }, { value: limit }, { value: 0 }, { value: 0 }];
  const fail = () => {
    throw new Error('not in this test');
  };
  const ctx: MidRuntime & { globals: MidGlobal[] } = {
    mem0: () => ({ u8, dv, size: buf.byteLength, pages: 1, grow: () => -1, fill: (d: number, x: number, n: number) => void u8.fill(x, d, d + n), copyWithin: (d: number, s: number, n: number) => void u8.copyWithin(d, s, s + n) }),
    strictBounds: false,
    globals,
    stackPointer: null,
    tables: [],
    funcs: [],
    call: (f: number, args: unknown[]) => mod.run(fnNames[f]!, args, ctx) as unknown[],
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
  body: (b: B, ...ps: V[]) => void;
}

/** the runtime of the toy heap: alloc(x) → a root (its cell's address + 1, an i64), collect(), overflow() */
const RUNTIME: FnSpec[] = [
  {
    // a cell holding x, from the bump pointer: its address + 1, as an i64
    name: 'alloc',
    params: ['i64'],
    results: ['i64'],
    body: (b, x) => {
      const top = b['global.get']({ global: G.top, ty: 'i32' });
      b['i64.store'](top, x, { offset: 0, align: 3 });
      b['global.set'](b['i32.add'](top, b['i32.const'](8)), { global: G.top });
      b.ret(b['i64.add'](b['i64.extend_i32_u'](top), b['i64.const'](1n)));
    },
  },
  {
    // a moving collection: every cell of the current half moves to the other half (the old cell poisoned, the bump
    // pointer moved with them), and every root on the root stack is updated to its cell's new address. A root the
    // stack does not hold still points to the poisoned cell.
    name: 'collect',
    params: [],
    results: [],
    body: b => {
      const cells = b.block('cells');
      const cell = b.block('cell');
      const roots = b.block('roots');
      const root = b.block('root');
      const bad = b.block('bad');
      const good = b.block('good');
      const done = b.block('done');
      const top = b['global.get']({ global: G.top, ty: 'i32' });
      const base = b['i32.and'](top, b['i32.const'](~(HALF - 1)));
      const [at] = typedParams(b, cells, ['i32']);
      const [w] = typedParams(b, roots, ['i32']);
      b.jump(cells.to(base));
      b.at(cells);
      b.br(b['i32.lt_u'](at, top), cell.to(), roots.to(b['i32.const'](ROOT_STACK)));
      b.at(cell);
      b['i64.store'](b['i32.xor'](at, b['i32.const'](HALF)), b['i64.load'](at, { offset: 0, align: 3 }), { offset: 0, align: 3 });
      b['i64.store'](at, b['i64.const'](POISON), { offset: 0, align: 3 });
      b.jump(cells.to(b['i32.add'](at, b['i32.const'](8))));
      b.at(roots);
      b.br(b['i32.lt_u'](w, b['global.get']({ global: G.sp, ty: 'i32' })), root.to(), done.to());
      b.at(root);
      // a zero word is no root; a cell's tagged address changes by the same xor
      const word = b['i64.load'](w, { offset: 0, align: 3 });
      const half = b['i32.and'](b['i32.wrap_i64'](word), b['i32.const'](~(HALF - 1)));
      b.br(b['i32.and'](b['i32.eqz'](b['i64.eqz'](word)), b['i32.ne'](half, base)), bad.to(), good.to());
      b.at(bad);
      b['global.set'](b['i32.add'](b['global.get']({ global: G.stale, ty: 'i32' }), b['i32.const'](1)), { global: G.stale });
      b.jump(good.to());
      b.at(good);
      b['i64.store'](w, b.select(word, b['i64.xor'](word, b['i64.const'](BigInt(HALF))), b['i64.eqz'](word)), { offset: 0, align: 3 });
      b.jump(roots.to(b['i32.add'](w, b['i32.const'](8))));
      b.at(done);
      b['global.set'](b['i32.xor'](top, b['i32.const'](HALF)), { global: G.top });
      b.ret();
    },
  },
  {
    name: 'overflow',
    params: [],
    results: [],
    body: b => {
      b['global.set'](b['i32.add'](b['global.get']({ global: G.overflows, ty: 'i32' }), b['i32.const'](1)), { global: G.overflows });
      b.ret();
    },
  },
];

/** a module of the runtime and these functions, verified */
function module(...fns: FnSpec[]) {
  const all = [...RUNTIME, ...fns];
  const mod = Mid.module();
  all.forEach((s, i) => {
    const f = mod.fn(s.name, s.params.map(() => null), (b, ...ps) => s.body(b as unknown as B, ...(ps as V[])));
    Object.assign(f.meta, { index: i, params: s.params, results: s.results });
  });
  Object.assign(mod.meta, {
    fnNames: all.map(s => s.name),
    funcTypes: all.map(s => ({ params: s.params, results: s.results })),
    types: [],
    imports: 0,
    globals: Object.values(G).map(() => ({ type: 'i32', mutable: true })),
    tables: [],
  } as unknown as ModuleMeta);
  mod.apply(tk.seq(tk.std.verifySSA, verifyMid));
  return mod;
}

const index = (name: string, ...fns: FnSpec[]) => [...RUNTIME, ...fns].findIndex(s => s.name === name);
/** a call of a runtime function from a function among `fns` */
const call = (b: B, fns: FnSpec[], name: string, ...args: V[]): V => {
  const s = [...RUNTIME, ...fns].find(x => x.name === name)!;
  return b.call(...args, { func: index(name, ...fns), ty: s.results.join(',') });
};
/** a value the front end marks as a root */
const root = (v: V): V => (GC_ROOT.set(v, true), v);

const precise = (mod: ReturnType<typeof module>) =>
  keepGcRoots(mod as never, { mode: 'precise', collectors: ['collect'], rootStack: { sp: G.sp, limit: G.limit, overflow: 'overflow' } });
const run = (mod: ReturnType<typeof module>, fn: string, args: unknown[], limit?: number) => {
  const ctx = runtime(mod, limit);
  const r = mod.run(fn, args, ctx) as unknown[];
  return { r: r[0], ctx };
};
const verified = (mod: ReturnType<typeof module>) => mod.apply(tk.seq(tk.std.verifySSA, verifyMid));

/** a cell's value: its address is the root less one (a mid offset is never negative, so through an i32.sub) */
const load = (b: B, r: V): V => b['i64.load'](b['i32.sub'](b['i32.wrap_i64'](r), b['i32.const'](1)), { offset: 0, align: 3 });

// ---------------------------------------------------------------- the loop: two roots across a call in a loop
/** f(n): two cells, 10 and 20; n times: collect, then add both cells to a sum */
const LOOP: FnSpec[] = [
  {
    name: 'f',
    params: ['i32'],
    results: ['i64'],
    body: (b, n) => {
      const fns = LOOP;
      const a = root(call(b, fns, 'alloc', b['i64.const'](10n)));
      const c = root(call(b, fns, 'alloc', b['i64.const'](20n)));
      const head = b.block('head');
      const body = b.block('body');
      const exit = b.block('exit');
      const [i, sum] = typedParams(b, head, ['i32', 'i64']);
      const [r] = typedParams(b, exit, ['i64']);
      b.jump(head.to(b['i32.const'](0), b['i64.const'](0n)));
      b.at(head);
      b.br(b['i32.lt_s'](i, n), body.to(), exit.to(sum));
      b.at(body);
      call(b, fns, 'collect');
      const s2 = b['i64.add'](sum, b['i64.add'](load(b, a), load(b, c)));
      b.jump(head.to(b['i32.add'](i, b['i32.const'](1)), s2));
      b.at(exit);
      b.ret(r);
    },
  },
];

test('precise: roots kept across collections in a loop, missed without the pass', () => {
  const without = module(...LOOP);
  assert.notEqual(run(without, 'f', [3]).r, 90n, 'without the pass the cells are read after they moved');
  const mod = module(...LOOP);
  const stats = precise(mod);
  verified(mod);
  assert.equal(stats.calls, 1);
  assert.equal(stats.stores, 2);
  assert.equal(stats.reloads, 2);
  assert.equal(stats.maxBytes, 16);
  const { r, ctx } = run(mod, 'f', [3]);
  assert.equal(r, 90n);
  assert.equal(ctx.globals[G.sp]!.value, ROOT_STACK, 'every root-stack word is given back');
  // and after mid's optimizer, which must keep the reloads (volatile) and not merge old and new addresses
  keepCollectorsCalled(mod as never, ['collect']);
  mid.standard.run(mod as never);
  verified(mod);
  assert.equal(run(mod, 'f', [5]).r, 150n);
});

// ---------------------------------------------------------------- a merge: reloaded on one path only
const MERGE: FnSpec[] = [
  {
    name: 'f',
    params: ['i32'],
    results: ['i64'],
    body: (b, c) => {
      const a = root(call(b, MERGE, 'alloc', b['i64.const'](7n)));
      const yes = b.block('yes');
      const join = b.block('join');
      b.br(c, yes.to(), join.to());
      b.at(yes);
      call(b, MERGE, 'collect');
      b.jump(join.to());
      b.at(join);
      // a is used after the merge of a path with the call and a path without it
      b.ret(b['i64.add'](load(b, a), load(b, a)));
    },
  },
];

test('precise: the SSA repair at a merge of a path with the call and one without', () => {
  const mod = module(...MERGE);
  precise(mod);
  verified(mod);
  assert.equal(run(mod, 'f', [1]).r, 14n);
  assert.equal(run(mod, 'f', [0]).r, 14n);
  const join = (mod.fn('f') as any).block('join');
  assert.equal(join.params.length, 1, 'the join takes the value or its reload as a block parameter');
});

test('precise: three pairwise conflicts require three stable homes even though each call keeps two roots', () => {
  const mod = module({
    name: 'f', params: ['i32'], results: ['i64'],
    body(b, k) {
      const cells = [1n, 2n, 4n].map(n => root(call(b, [], 'alloc', b['i64.const'](n))));
      const pairs = [[0, 1], [1, 2], [0, 2]];
      const arms = pairs.map(([i, j]) => b.block('pair' + i + j));
      b.switch(k, [[0, arms[0].to()], [1, arms[1].to()]], arms[2].to());
      pairs.forEach(([i, j], arm) => {
        b.at(arms[arm]);
        call(b, [], 'collect');
        b.ret(b['i64.add'](load(b, cells[i]), load(b, cells[j])));
      });
    },
  });
  const stats = precise(mod);
  verified(mod);
  assert.equal(stats.maxBytes, 3 * ROOT_SLOT_BYTES);
  const room = ROOT_STACK + stats.maxBytes;
  for (const [arm, sum] of [3n, 6n, 5n].entries()) {
    const { r, ctx } = run(mod, 'f', [arm], room);
    assert.equal(r, sum);
    assert.equal(ctx.globals[G.sp].value, ROOT_STACK);
    assert.equal(ctx.globals[G.stale].value, 0);
  }
  const ctx = runtime(mod, room - ROOT_SLOT_BYTES);
  assert.throws(() => mod.run('f', [0], ctx), /unreachable/);
  assert.equal(ctx.globals[G.overflows].value, 1);
});

// ---------------------------------------------------------------- two calls, a block parameter, a select
const TWO: FnSpec[] = [
  {
    name: 'f',
    params: ['i32'],
    results: ['i64'],
    body: (b, c) => {
      const a = root(call(b, TWO, 'alloc', b['i64.const'](3n)));
      const d = root(call(b, TWO, 'alloc', b['i64.const'](4n)));
      // a block parameter receiving roots, and a select of roots: roots by the closure, not marked by the front end
      const k = b.block('k');
      const [p] = typedParams(b, k, ['i64']);
      b.jump(k.to(a));
      b.at(k);
      const s = b.select(a, d, c);
      call(b, TWO, 'collect');
      const x = load(b, p);
      call(b, TWO, 'collect');
      b.ret(b['i64.add'](b['i64.mul'](x, b['i64.const'](100n)), b['i64.add'](b['i64.mul'](load(b, p), b['i64.const'](10n)), load(b, s))));
    },
  },
];

test('precise: a value live across two calls, roots through a block parameter and a select', () => {
  const mod = module(...TWO);
  const stats = precise(mod);
  verified(mod);
  assert.equal(stats.calls, 2);
  assert.equal(run(mod, 'f', [1]).r, 333n);
  assert.equal(run(mod, 'f', [0]).r, 334n);
});

// ---------------------------------------------------------------- an inlined callee
const INLINE: FnSpec[] = [
  {
    // g(r): collect, then the cell's value; small, so the optimizer inlines it
    name: 'g',
    params: ['i64'],
    results: ['i64'],
    body: (b, r) => {
      root(r);
      call(b, INLINE, 'collect');
      b.ret(load(b, r));
    },
  },
  {
    name: 'f',
    params: [],
    results: ['i64'],
    body: b => {
      const a = root(call(b, INLINE, 'alloc', b['i64.const'](5n)));
      const c = root(call(b, INLINE, 'alloc', b['i64.const'](6n)));
      const x = call(b, INLINE, 'g', a);
      b.ret(b['i64.add'](b['i64.mul'](x, b['i64.const'](10n)), load(b, c)));
    },
  },
];

test('precise: an inlined callee keeps its own reservation, saves and reloads', () => {
  const mod = module(...INLINE);
  precise(mod);
  verified(mod);
  assert.equal(run(mod, 'f', []).r, 56n, 'before inlining');
  keepCollectorsCalled(mod as never, ['collect']);
  mid.standard.run(mod as never);
  verified(mod);
  const f = mod.fn('f') as any;
  assert.ok(!(f.values() as V[]).some(v => v.kind === 'call' && v.attrs.func === index('g', ...INLINE)), 'g was inlined into f');
  const { r, ctx } = run(mod, 'f', []);
  assert.equal(r, 56n);
  assert.equal(ctx.globals[G.sp]!.value, ROOT_STACK);
});

// ---------------------------------------------------------------- the root stack's overflow
const DEEP: FnSpec[] = [
  {
    // f(n): a root held across a recursive call, n deep
    name: 'f',
    params: ['i32'],
    results: ['i64'],
    body: (b, n) => {
      const a = root(call(b, DEEP, 'alloc', b['i64.extend_i32_u'](n)));
      const more = b.block('more');
      const leaf = b.block('leaf');
      b.br(n, more.to(), leaf.to());
      b.at(more);
      const r = b.call(b['i32.sub'](n, b['i32.const'](1)), { func: index('f', ...DEEP), ty: 'i64' });
      call(b, DEEP, 'collect');
      b.ret(b['i64.add'](r, load(b, a)));
      b.at(leaf);
      b.ret(b['i64.const'](0n));
    },
  },
];

test('precise: recursion holds a word per frame, and an overflow calls the overflow function and traps', () => {
  const mod = module(...DEEP);
  precise(mod);
  verified(mod);
  assert.equal(run(mod, 'f', [10]).r, 55n);
  const ctx = runtime(mod, ROOT_STACK + 8 * 4);
  assert.throws(() => mod.run('f', [10], ctx), /unreachable/);
  assert.equal(ctx.globals[G.overflows]!.value, 1);
});

// ---------------------------------------------------------------- words a call does not keep (CTK-JS-017 §2.2)
const STALE: FnSpec[] = [
  {
    // h(): two roots across a collection; its words are left holding them when it returns
    name: 'h',
    params: [],
    results: ['i64'],
    body: b => {
      const a = root(call(b, STALE, 'alloc', b['i64.const'](1n)));
      const c = root(call(b, STALE, 'alloc', b['i64.const'](2n)));
      call(b, STALE, 'collect');
      b.ret(b['i64.add'](load(b, a), load(b, c)));
    },
  },
  {
    // k(): its first collecting call keeps one root, its second two: the first does not write word 1
    name: 'k',
    params: [],
    results: ['i64'],
    body: b => {
      const a = root(call(b, STALE, 'alloc', b['i64.const'](5n)));
      call(b, STALE, 'collect');
      const d = root(call(b, STALE, 'alloc', b['i64.const'](6n)));
      call(b, STALE, 'collect');
      b.ret(b['i64.add'](b['i64.mul'](load(b, a), b['i64.const'](10n)), load(b, d)));
    },
  },
  {
    // main(): h, a collection with h's words above the top, then k over them
    name: 'main',
    params: [],
    results: ['i64'],
    body: b => {
      const x = b.call({ func: index('h', ...STALE), ty: 'i64' });
      call(b, STALE, 'collect');
      const y = b.call({ func: index('k', ...STALE), ty: 'i64' });
      b.ret(b['i64.add'](b['i64.mul'](x, b['i64.const'](100n)), y));
    },
  },
];

test('precise: a call stores only the roots it keeps; the entry zeroes the words, so no frame sees an earlier one\'s', () => {
  const mod = module(...STALE);
  const stats = precise(mod);
  verified(mod);
  // h: 2 stores; k: 1, then only d (a's word holds its reload: D2), no zero store before a call; 2 + 2 + 0 words
  // zeroed in the entries (main keeps nothing)
  assert.equal(stats.stores, 4);
  assert.equal(stats.zeros, 4);
  const { r, ctx } = run(mod, 'main', []);
  assert.equal(r, 356n);
  // k's first collection: its word 1 was h's, which pointed into the half main's collection left; zeroed at k's entry
  assert.equal(ctx.globals[G.stale]!.value, 0, 'every word below the top is zero or a cell of the current half');
  assert.equal(ctx.globals[G.sp]!.value, ROOT_STACK);
});

// ---------------------------------------------------------------- one save per root per path (CTK-JS-017 D2)
const CHAIN: FnSpec[] = [
  {
    // f(c): a root across three collections in a row, then across a diamond whose one arm collects, then used
    name: 'f',
    params: ['i32'],
    results: ['i64'],
    body: (b, c) => {
      const a = root(call(b, CHAIN, 'alloc', b['i64.const'](8n)));
      call(b, CHAIN, 'collect');
      call(b, CHAIN, 'collect');
      call(b, CHAIN, 'collect');
      const yes = b.block('yes');
      const join = b.block('join');
      b.br(c, yes.to(), join.to());
      b.at(yes);
      call(b, CHAIN, 'collect');
      b.jump(join.to());
      b.at(join);
      call(b, CHAIN, 'collect');
      b.ret(load(b, a));
    },
  },
];

test('precise: a root kept across calls in a row is stored once; a word that holds the value on every path is not stored again', () => {
  const mod = module(...CHAIN);
  const stats = precise(mod);
  verified(mod);
  // stored before the first call only: after it, each word holds the reload the next call would store, on the arm
  // too, and at the join the word holds the repair's parameter on both edges; reloaded only after the last call
  assert.deepEqual([stats.calls, stats.stores, stats.reloads], [5, 1, 1]);
  for (const c of [0, 1]) {
    const { r, ctx } = run(mod, 'f', [c]);
    assert.equal(r, 8n);
    assert.equal(ctx.globals[G.stale]!.value, 0);
  }
});

// ---------------------------------------------------------------- the derived-pointer check
const DERIVED: FnSpec[] = [
  {
    // an untagged address computed from a root, used after a collecting call: wrong after a move
    name: 'f',
    params: [],
    results: ['i64'],
    body: b => {
      const a = root(call(b, DERIVED, 'alloc', b['i64.const'](9n)));
      const addr = b['i32.sub'](b['i32.wrap_i64'](a), b['i32.const'](1));
      call(b, DERIVED, 'collect');
      b.ret(b['i64.load'](addr, { offset: 0, align: 3 }));
    },
  },
];

test('precise: under TK_CHECKS, an address derived from a root and live across a collecting call is an error', () => {
  const mod = module(...DERIVED);
  if (tk.checks()) assert.throws(() => precise(mod), /keepGcRoots: in f, .* is an address computed from a root .* live across the collecting call/);
  else assert.doesNotThrow(() => precise(mod));
});

test('precise: calls that cannot reach the collector keep nothing; the mode needs a root stack', () => {
  const NONE: FnSpec[] = [
    {
      name: 'f',
      params: [],
      results: ['i64'],
      body: b => {
        const a = root(call(b, NONE, 'alloc', b['i64.const'](2n)));
        call(b, NONE, 'overflow');
        b.ret(load(b, a));
      },
    },
  ];
  const mod = module(...NONE);
  const stats = precise(mod);
  assert.equal(stats.calls, 0);
  assert.equal(stats.functions, 0);
  assert.throws(() => keepGcRoots(mod as never, { mode: 'precise' }), /needs a root stack/);
});

for (const indirect of [false, true]) test(`a caller keeps roots when a callee tail-calls a collector ${indirect ? 'indirectly' : 'directly'}`, () => {
  const p = mid.program({
    globals: [ROOT_STACK, ROOT_LIMIT].map(value => ({ type: { type: 'i32', mutable: true }, init: [{ op: 'i32.const', value }] })),
    mems: [{ limits: { min: 1 } }],
  });
  const gc = p.declare('collect', [], []);
  const forward = p.declare('forward', [], []);
  const use = p.declare('caller', ['i32'], ['i32']);
  p.define(gc, b => b.ret());
  p.define(forward, b => {
    if (indirect) b['tail.call_indirect'](b['i32.const'](p.tableIndex('collect')), { sig: p.typeIndex([], []), table: 0 });
    else b['tail.call']({ func: gc });
    b.ret();
  });
  p.define(use, (b, value) => {
    root(value);
    b.call({ func: forward, ty: '' });
    b.ret(value);
  });
  const { ir } = p.finish();
  const stats = keepGcRoots(ir, { mode: 'precise', collectors: ['collect'], rootStack: { sp: 0, limit: 1 } });
  ir.apply(verifyMid);
  assert.equal(stats.stores, 1);
  assert.equal(stats.reloads, 1);
});

test('trace precise roots, packed fields and an empty range without touching padding', () => {
  const p = mid.program({ mems: [{ limits: { min: 1 } }] });
  p.define(p.declare('trace', [], []), b => {
    const c = new MidControl(b);
    const at = (n: number) => b['i32.const'](n);
    const narrow = (x: V) => b['i32.add'](x, b['i32.const'](1));
    const wide = (x: V) => b['i64.add'](x, b['i64.const'](1n));
    emitTraceRange(c, at(0), at(16), { slots: 'roots', type: 'i32', forward: narrow });
    emitTraceRange(c, at(16), at(24), { slots: 'fields', type: 'i32', forward: narrow });
    emitTraceRange(c, at(24), at(32), { slots: 'roots', type: 'i64', forward: wide });
    emitTraceRange(c, at(32), at(48), { slots: 'fields', type: 'i64', forward: wide });
    emitTraceRange(c, at(48), at(48), { slots: 'fields', type: 'i64', forward: wide });
    c.ret();
  });
  const { ir } = p.finish();
  ir.apply(tk.seq(tk.std.verifySSA, verifyMid));
  const ctx = runtime(ir);
  const { dv } = ctx.mem0();
  [11, 101, 22, 102, 33, 44].forEach((n, i) => dv.setUint32(i * 4, n, true));
  // Carry across the low 32 bits tests both halves of each wide word.
  for (let pos = 24; pos < 48; pos += 8) dv.setBigUint64(pos, 0x1ffffffffn, true);
  ir.run('trace', [], ctx);
  assert.deepEqual([0, 4, 8, 12, 16, 20].map(pos => dv.getUint32(pos, true)), [12, 101, 23, 102, 34, 45]);
  for (let pos = 24; pos < 48; pos += 8) assert.equal(dv.getBigUint64(pos, true), 0x200000000n);
  assert.equal(dv.getBigUint64(48, true), 0n);
});
