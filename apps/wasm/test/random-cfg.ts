// random-cfg.ts — the random CFGs of structurize.test.ts and goto.test.ts (a generator of mid functions whose blocks
// branch anywhere), their inputs, mid's results on them, and a module shell for their Wasm. A module of its own so
// scripts can use it.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { Mid, typedParams } from '@go-go-golems/ctk-mid';
import type { MidIR, WasmModule } from '@go-go-golems/ctk-mid';

type V = AnyValue;
type B = AnyBuilder & Record<string, any>;

/** mulberry32 */
export function rng(seed: number) {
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
 *
 * `into`: a module to add it to, under a name and an index, instead of one of its own. That module's Mid has computed
 * goto (mid's goto.ts), which then stands for every switch: each goto leads to the targets of all of them, with
 * arguments of its own, and its address says to which.
 */
export function randomFunction(seed: number, into?: { mod: ModuleOf<MidIR>; name: string; index: number }): ModuleOf<MidIR> {
  const r = rng(seed);
  const n = 3 + r.int(8);
  // the skeleton: b0 -> b1; b_i -> d_i, exit; d_i -> targets
  const targets = new Map<number, { kind: 'jump' | 'br' | 'switch'; to: number[] }>();
  for (let i = 1; i <= n; i++) {
    const kind = r.pick(['jump', 'br', 'br', 'switch'] as const);
    const k = kind === 'jump' ? 1 : kind === 'br' ? 2 : 2 + r.int(3);
    targets.set(i, { kind, to: Array.from({ length: k }, () => 1 + r.int(n)) });
  }
  const anywhere = into ? [...new Set([...targets.values()].filter(t => t.kind === 'switch').flatMap(t => t.to))] : [];
  const names = ['b0', ...Array.from({ length: n }, (_, i) => `b${i + 1}`), ...Array.from({ length: n }, (_, i) => `d${i + 1}`), 'exit'];
  const succ = (x: string): string[] => {
    if (x === 'b0') return ['b1'];
    if (x === 'exit') return [];
    const i = Number(x.slice(1));
    const t = targets.get(i)!;
    return x[0] === 'b' ? [`d${i}`, 'exit'] : (into && t.kind === 'switch' ? anywhere : t.to).map(j => `b${j}`);
  };
  const dom = tk.std.dominators({ nodes: names, entry: 'b0', succ });
  const reachable = new Set(dom.rpo);

  const mod = into?.mod ?? Mid.module();
  if (!into) {
    mod.meta.funcTypes = [{ params: ['i32', 'i32', 'i32'], results: ['i32'] }];
    mod.meta.types = mod.meta.funcTypes;
    mod.meta.globals = [];
  }
  const fn = mod.fn(into?.name ?? 'f', [null, null, null], (b0: any, a: V, bb: V, fuel: V) => {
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
      else if (into) {
        const k = b['i32.and'](b['i32.shr_u'](sel, b['i32.const'](r.int(8))), b['i32.const'](3));
        const label = (j: number) => b['goto.label']({ case: j });
        const [last, ...others] = [...t.to].reverse();
        b.goto(others.reduce((rest, j, c) => b.select(label(j), rest, b['i32.eq'](k, b['i32.const'](c))), label(last)), anywhere.map(j => [j, edge(j)]));
      } else {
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
  fn.meta.index = into?.index ?? 0;
  fn.meta.params = ['i32', 'i32', 'i32'];
  fn.meta.results = ['i32'];
  return mod;
}

export const INPUTS: [number, number, number][] = [
  [1, 2, 1],
  [7, -3, 2],
  [123, 456, 3],
  [-1, 0x7fff, 5],
  [99, 98, 8],
  [5, 17, 13],
  [0x1234567, -999, 30],
];
export const runAll = (mod: ModuleOf<MidIR>) => INPUTS.map(args => mod.run('f', args, { fuel: 1_000_000 }));

export const SHELL: WasmModule = {
  tags: [],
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
