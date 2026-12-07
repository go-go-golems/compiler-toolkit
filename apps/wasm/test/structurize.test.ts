// The structurizer (backend/wasm/) on random CFGs, with mid's interpreter as the oracle (design §5.4): a generator of
// functions whose blocks branch anywhere (so most CFGs of more than two blocks are irreducible), with arithmetic on
// block parameters and on values of dominating blocks, and a step counter that every cycle decrements, so every run
// ends. Each function runs on mid's interpreter as it is; then after makeReducible (node splitting, a dispatch, and the
// default), which must leave a reducible, verified function that computes the same; then emitted as Wasm, encoded,
// decoded, validated, translated back and run again, which must compute the same.
//
// CTK_RANDOM_CFGS sets how many graphs (default 300; `CTK_RANDOM_CFGS=5000` for a long run, which prints how many
// were reducible, split and dispatched).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { Mid, typedParams, verifyMid } from '@go-go-golems/ctk-mid';
import type { MidIR, WasmModule } from '@go-go-golems/ctk-mid';
import { emitModule } from '../src/backend/wasm/pipeline.ts';
import { isReducible, makeReducible } from '../src/backend/wasm/reducible.ts';
import type { ReducibleOptions } from '../src/backend/wasm/reducible.ts';
import { encode } from '../src/encode.ts';
import { compile, instantiate } from '../src/runtime.ts';

type V = AnyValue;
type B = AnyBuilder & Record<string, any>;

/** mulberry32 */
function rng(seed: number) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, int: (n: number) => Math.floor(next() * n), pick: <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)] };
}

const BINOPS = ['i32.add', 'i32.sub', 'i32.mul', 'i32.xor', 'i32.and', 'i32.or', 'i32.rotl', 'i32.shr_u'];

/**
 * A random function f(a, b, fuel) -> i32. Blocks b1…bn take (x, y, fuel); each computes, decrements fuel, leaves for
 * the exit when fuel runs out, else goes on in its decision block d_i, which jumps, branches or switches to any of the
 * b's. Values of dominating blocks are used across blocks, so the irreducibility fixes must repair SSA.
 */
export function randomFunction(seed: number): ModuleOf<MidIR> {
  const r = rng(seed);
  const n = 3 + r.int(8);
  // the skeleton: b0 -> b1; b_i -> d_i, exit; d_i -> targets
  const targets = new Map<number, { kind: 'jump' | 'br' | 'switch'; to: number[] }>();
  for (let i = 1; i <= n; i++) {
    const kind = r.pick(['jump', 'br', 'br', 'switch'] as const);
    const k = kind === 'jump' ? 1 : kind === 'br' ? 2 : 2 + r.int(3);
    targets.set(i, { kind, to: Array.from({ length: k }, () => 1 + r.int(n)) });
  }
  const names = ['b0', ...Array.from({ length: n }, (_, i) => `b${i + 1}`), ...Array.from({ length: n }, (_, i) => `d${i + 1}`), 'exit'];
  const succ = (x: string): string[] => {
    if (x === 'b0') return ['b1'];
    if (x === 'exit') return [];
    const i = Number(x.slice(1));
    return x[0] === 'b' ? [`d${i}`, 'exit'] : targets.get(i)!.to.map(j => `b${j}`);
  };
  const dom = tk.std.dominators({ nodes: names, entry: 'b0', succ });
  const reachable = new Set(dom.rpo);

  const mod = Mid.module();
  mod.meta.funcTypes = [{ params: ['i32', 'i32', 'i32'], results: ['i32'] }];
  mod.meta.types = mod.meta.funcTypes;
  mod.meta.globals = [];
  const fn = mod.fn('f', [null, null, null], (b0: any, a: V, bb: V, fuel: V) => {
    const b = b0 as B;
    const fnv = b.fn;
    const blocks = new Map<string, Block<any>>([['b0', b.current]]);
    for (const x of dom.rpo) if (x !== 'b0') blocks.set(x, fnv.addBlock(x));
    const params = new Map<string, V[]>();
    for (const x of dom.rpo) {
      if (x[0] === 'b' && x !== 'b0') params.set(x, typedParams(b, blocks.get(x)!, ['i32', 'i32', 'i32']));
      if (x === 'exit') params.set(x, typedParams(b, blocks.get(x)!, ['i32']));
    }
    const defs = new Map<string, V[]>();
    const avail = (x: string): V[] => {
      const out: V[] = [];
      for (let p = dom.idomOf(x); p !== null; p = dom.idomOf(p)) out.push(...(defs.get(p) ?? []));
      return out;
    };
    const fuelOf = new Map<string, V>();
    for (const x of dom.rpo) {
      b.at(blocks.get(x)!);
      const own: V[] = [];
      if (x === 'b0') {
        b.jump(blocks.get('b1')!.to(a, bb, fuel));
        defs.set(x, [a, bb]);
        continue;
      }
      if (x === 'exit') {
        b.ret(params.get(x)![0]);
        continue;
      }
      const i = Number(x.slice(1));
      const pool = (): V[] => [...(params.get(x) ?? []), ...avail(x), ...own];
      const operand = (): V => (r.next() < 0.2 ? b['i32.const'](r.int(64) - 8) : r.pick(pool()));
      const compute = (k: number) => {
        for (let j = 0; j < k; j++) {
          const op = r.pick(BINOPS);
          own.push(r.next() < 0.1 ? b.select(operand(), operand(), operand()) : b[op](operand(), operand()));
        }
      };
      if (x[0] === 'b') {
        const [px, py, pf] = params.get(x)!;
        compute(1 + r.int(3));
        // an i64 detour now and then: another class of locals
        if (r.next() < 0.3) own.push(b['i32.wrap_i64'](b['i64.mul'](b['i64.extend_i32_s'](r.pick(own)), b['i64.const'](BigInt(3 + r.int(5))))));
        const f1 = b['i32.sub'](pf, b['i32.const'](1));
        fuelOf.set(x, f1);
        const res = b['i32.xor'](b['i32.add'](r.pick(own), px), b['i32.mul'](py, b['i32.const'](31)));
        defs.set(x, own);
        b.br(b['i32.gt_s'](f1, b['i32.const'](0)), blocks.get(`d${i}`)!.to(), blocks.get('exit')!.to(res));
        continue;
      }
      // a decision block
      if (r.next() < 0.5) compute(1);
      defs.set(x, own);
      const f1 = fuelOf.get(`b${i}`)!;
      const t = targets.get(i)!;
      const edge = (j: number) => blocks.get(`b${j}`)!.to(operand(), operand(), f1);
      const sel = r.pick(pool());
      if (t.kind === 'jump') b.jump(edge(t.to[0]));
      else if (t.kind === 'br') b.br(b['i32.and'](sel, b['i32.const'](1 << r.int(4))), edge(t.to[0]), edge(t.to[1]));
      else {
        // cases 0…k-1 (a br_table), from 10 (a br_table after a subtraction) or 1000 apart (a chain of br_if)
        const [base, stride] = r.pick([[0, 1], [10, 1], [-7, 1000]] as const);
        const k = b['i32.and'](b['i32.shr_u'](sel, b['i32.const'](r.int(8))), b['i32.const'](3));
        const idx = base === 0 ? k : b['i32.add'](b['i32.mul'](k, b['i32.const'](stride)), b['i32.const'](base));
        const cases = t.to.slice(0, -1).map((j, c) => [base + c * stride, edge(j)] as [number, any]);
        b.switch(idx, cases, edge(t.to[t.to.length - 1]));
      }
    }
    void reachable;
  });
  fn.meta.index = 0;
  fn.meta.params = ['i32', 'i32', 'i32'];
  fn.meta.results = ['i32'];
  return mod;
}

const INPUTS: [number, number, number][] = [
  [1, 2, 1],
  [7, -3, 2],
  [123, 456, 3],
  [-1, 0x7fff, 5],
  [99, 98, 8],
  [5, 17, 13],
  [0x1234567, -999, 30],
];
const runAll = (mod: ModuleOf<MidIR>) => INPUTS.map(args => mod.run('f', args, { fuel: 1_000_000 }));

const SHELL: WasmModule = {
  types: [{ params: ['i32', 'i32', 'i32'], results: ['i32'] }],
  imports: [],
  funcs: [0],
  tables: [],
  mems: [],
  globals: [],
  exports: [{ name: 'f', kind: 'func', index: 0 }],
  start: null,
  elems: [],
  datas: [],
  codes: [{ type: 0, locals: [], body: [] }],
  dataCount: null,
  names: new Map(),
  customs: [],
};

const COUNT = Number(process.env['CTK_RANDOM_CFGS'] ?? 300);

test(`random CFGs: makeReducible keeps what the function computes (split, dispatch, auto), ${COUNT} graphs`, () => {
  let irreducible = 0;
  const done = { split: 0, dispatch: 0, auto: 0 };
  for (let seed = 1; seed <= COUNT; seed++) {
    const mod = randomFunction(seed);
    mod.apply(tk.std.verifySSA);
    mod.apply(verifyMid);
    const want = runAll(mod);
    if (isReducible(mod.fn('f'))) continue;
    irreducible++;
    for (const mode of ['split', 'dispatch', 'auto'] as const) {
      const m = mod.clone();
      const opts: ReducibleOptions = { mode };
      const st = makeReducible(m.fn('f'), opts);
      if (st.splits + st.dispatches) done[mode]++;
      assert.ok(isReducible(m.fn('f')), `seed ${seed} ${mode}: still irreducible`);
      m.apply(tk.std.verifySSA);
      m.apply(verifyMid);
      assert.deepEqual(runAll(m), want, `seed ${seed} ${mode}`);
    }
  }
  assert.ok(irreducible >= COUNT / 5, `only ${irreducible} of ${COUNT} graphs are irreducible`);
  assert.ok(done.split === irreducible && done.dispatch === irreducible && done.auto === irreducible);
});

test(`random CFGs: Wasm out of mid computes what mid computes (reducible and irreducible), ${COUNT} graphs`, () => {
  const kinds = { reducible: 0, split: 0, dispatch: 0 };
  for (let seed = 1; seed <= COUNT; seed++) {
    const mod = randomFunction(seed);
    const want = runAll(mod);
    // every third irreducible graph through a dispatch, the others split
    const mode = seed % 3 === 0 ? 'dispatch' : 'auto';
    const { module, funcs } = emitModule(SHELL, mod.clone(), { reducible: { mode } });
    const st = funcs[0].stats.reducible;
    if (st.dispatches) kinds.dispatch++;
    else if (st.splits) kinds.split++;
    else kinds.reducible++;
    const inst = instantiate(compile(encode(module)));
    const got = INPUTS.map(args => inst.invoke('f', args));
    assert.deepEqual(got, want, `seed ${seed}`);
  }
  assert.ok(kinds.reducible > 0 && kinds.split > 0 && kinds.dispatch > 0, JSON.stringify(kinds));
  if (process.env["CTK_RANDOM_CFGS"]) console.log(JSON.stringify(kinds));
});

test('an irreducible loop: split within budget, dispatched over it', () => {
  // entry -> a or b; a <-> b (a cycle with two entries); a, b -> exit
  const make = () => {
    const mod = Mid.module();
    mod.fn('f', [null, null], (b0: any, x: V, n: V) => {
      const b = b0 as B;
      const fnv = b.fn;
      const [A, Bb, X] = ['a', 'b', 'exit'].map(nm => fnv.addBlock(nm));
      const [ax, an] = typedParams(b, A, ['i32', 'i32']);
      const [bx, bn] = typedParams(b, Bb, ['i32', 'i32']);
      const [r] = typedParams(b, X, ['i32']);
      b.br(b['i32.and'](x, b['i32.const'](1)), A.to(x, n), Bb.to(x, n));
      b.at(A);
      const a1 = b['i32.add'](ax, b['i32.const'](3));
      const an1 = b['i32.sub'](an, b['i32.const'](1));
      b.br(b['i32.gt_s'](an1, b['i32.const'](0)), Bb.to(a1, an1), X.to(a1));
      b.at(Bb);
      const b1 = b['i32.mul'](bx, b['i32.const'](5));
      const bn1 = b['i32.sub'](bn, b['i32.const'](1));
      b.br(b['i32.gt_s'](bn1, b['i32.const'](0)), A.to(b1, bn1), X.to(b1));
      b.at(X);
      b.ret(b['i32.xor'](r, x));
    });
    const f = mod.fn('f');
    f.meta.params = ['i32', 'i32'];
    f.meta.results = ['i32'];
    return mod;
  };
  const args = [[2, 5], [3, 5], [4, 1], [7, 9]];
  const want = args.map(a => make().run('f', a));
  const split = make();
  assert.ok(!isReducible(split.fn('f')));
  const s1 = makeReducible(split.fn('f'));
  assert.deepEqual([s1.splits, s1.dispatches, s1.copiedBlocks], [1, 0, 1]);
  assert.deepEqual(args.map(a => split.run('f', a)), want);
  const over = make();
  const s2 = makeReducible(over.fn('f'), { maxBlocks: 0 });
  assert.deepEqual([s2.splits, s2.dispatches], [0, 1]);
  over.apply(tk.std.verifySSA);
  over.apply(verifyMid);
  assert.deepEqual(args.map(a => over.run('f', a)), want);
});
