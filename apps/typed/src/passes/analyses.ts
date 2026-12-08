// analyses.ts — the analyses the passes read, each a tk.analysis (computed when first read, cached per revision of the
// function): liveness and reaching definitions of locals (tk.std.dataflow), intervals of i32 locals (tk.std.dataflow
// over a graph of blocks and branch edges, so a branch narrows its condition's locals on each edge), and a
// single-assignment view (Cytron et al. on tk.std.dominators). Dominators and loops are the toolkit's
// (tk.std.dominators, tk.std.loops). Ports of the workbench's src/typed/analyses.ts and ssa.ts onto the toolkit.

import { tk } from '@go-go-golems/compiler-toolkit';
import { stmtsOf, treeOf, type TypedBlock, type TypedFn, type TypedValue } from '../ir.ts';

export const MIN = -2147483648,
  MAX = 2147483647;
export type Range = [number, number];
const FULL: Range = [MIN, MAX];

/** the locals a tree reads */
export function readsOf(v: TypedValue, acc = new Set<number>()): Set<number> {
  for (const x of treeOf(v)) if (x.kind === 'get') acc.add(x.attrs.local);
  return acc;
}
/** the trees a statement evaluates (its arguments) */
export const stmtTrees = (s: TypedValue): TypedValue[] => s.args as TypedValue[];
const blocksOf = (f: TypedFn) => f.blocks as TypedBlock[];

// ------------------------------------------------------------------ liveness
export interface LiveView {
  in(b: TypedBlock): ReadonlySet<number>;
  out(b: TypedBlock): ReadonlySet<number>;
  /** the locals live just after a statement */
  after(s: TypedValue): ReadonlySet<number>;
}
export const liveness = tk.analysis('typed.liveness', (f: TypedFn): LiveView => {
  const step = (s: TypedValue, live: Set<number>) => {
    if (s.kind === 'set') live.delete(s.attrs.local);
    for (const t of stmtTrees(s)) readsOf(t, live);
  };
  const r = tk.std.dataflow(f as any, {
    dir: 'backward',
    ...tk.lattice.sets,
    transfer: (b: any, out: Set<number>) => {
      const live = new Set(out);
      const ss = stmtsOf(b);
      for (let i = ss.length - 1; i >= 0; i--) step(ss[i], live);
      return live;
    },
  });
  const after = new Map<TypedValue, Set<number>>();
  for (const b of blocksOf(f)) {
    const now = new Set<number>(r.out(b) as Set<number>);
    const ss = stmtsOf(b);
    for (let i = ss.length - 1; i >= 0; i--) {
      after.set(ss[i], new Set(now));
      step(ss[i], now);
    }
  }
  return {
    in: b => (r.in(b) as Set<number>) ?? new Set(),
    out: b => (r.out(b) as Set<number>) ?? new Set(),
    after: s => after.get(s) ?? new Set(),
  };
});

// ------------------------------------------------------------------ reaching definitions
/** a definition: a `set` statement, or a local's value at entry (`param:i`, `init:i`) */
export type Def = TypedValue | string;
export const defLocal = (d: Def): number => (typeof d === 'string' ? +d.split(':')[1] : d.attrs.local);
export interface ReachView {
  /** the definitions of local l that reach statement s */
  at(s: TypedValue, l: number): Def[];
  /** the `set` statements of local l */
  defsOf(l: number): TypedValue[];
}
export const reaching = tk.analysis('typed.reaching', (f: TypedFn): ReachView => {
  const locals = (f.meta.locals ?? []) as { param: boolean }[];
  const step = (now: Set<Def>, s: TypedValue) => {
    if (s.kind !== 'set') return;
    for (const d of [...now]) if (defLocal(d) === s.attrs.local) now.delete(d);
    now.add(s);
  };
  const r = tk.std.dataflow(f as any, {
    ...tk.lattice.sets,
    boundary: new Set<Def>(locals.map((l, i) => (l.param ? 'param:' : 'init:') + i)),
    transfer: (b: any, inn: Set<Def>) => {
      const s = new Set(inn);
      for (const x of stmtsOf(b)) step(s, x);
      return s;
    },
  });
  // queries walk back from the statement in its block to the last `set` of the local, else take the block's entry
  // definitions (grouped by local once per block): no copy of the reaching set per statement, which a function with
  // a thousand locals (an inlined Candela kernel) cannot afford
  const stmts = new Map<TypedBlock, TypedValue[]>(),
    grouped = new Map<TypedBlock, Map<number, Def[]>>();
  let defs: Map<number, TypedValue[]> | null = null;
  const stmtsIn = (b: TypedBlock) => stmts.get(b) ?? (stmts.set(b, stmtsOf(b)), stmts.get(b)!);
  const entryDefs = (b: TypedBlock) => {
    let g = grouped.get(b);
    if (!g) {
      g = new Map();
      for (const d of (r.in(b) as Set<Def>) ?? []) {
        const l = defLocal(d);
        g.set(l, [...(g.get(l) ?? []), d]);
      }
      grouped.set(b, g);
    }
    return g;
  };
  return {
    at: (s, l) => {
      const b = s.block as TypedBlock,
        ss = stmtsIn(b);
      for (let i = ss.indexOf(s) - 1; i >= 0; i--) if (ss[i].kind === 'set' && ss[i].attrs.local === l) return [ss[i]];
      return entryDefs(b).get(l) ?? [];
    },
    defsOf: l => {
      if (!defs) {
        defs = new Map();
        for (const b of blocksOf(f))
          for (const x of stmtsIn(b)) if (x.kind === 'set') defs.set(x.attrs.local, [...(defs.get(x.attrs.local) ?? []), x]);
      }
      return defs.get(l) ?? [];
    },
  };
});

// ------------------------------------------------------------------ ranges
type Env = ReadonlyMap<number, Range>;
const clampRange = (lo: number, hi: number): Range => [Math.max(MIN, lo), Math.min(MAX, hi)];

/** the interval of an i32 tree, given intervals of locals (`read` overrides how a `get` is read) */
export function evalRange(v: TypedValue, env: Env, read?: (get: TypedValue) => Range | undefined): Range {
  const k = v.kind;
  switch (k) {
    case 'const':
      return [v.attrs.value, v.attrs.value];
    case 'get': {
      const locals = v.fn.meta.locals as { type: string }[];
      if (locals[v.attrs.local]?.type === 'f32') return FULL;
      const r = read ? read(v) : env.get(v.attrs.local);
      return r ? [r[0], r[1]] : FULL;
    }
    case 'eqz':
    case 'eq':
    case 'ne':
    case 'lt':
    case 'gt':
    case 'le':
    case 'ge':
    case 'ltu':
    case 'geu':
    case 'gtu':
    case 'leu':
    case 'feq':
    case 'fne':
    case 'flt':
    case 'fgt':
    case 'fle':
    case 'fge':
      return [0, 1];
    case 'load16u':
      return [0, 65535];
  }
  if (v.args.length !== 2) return FULL;
  const a = evalRange(v.args[0] as TypedValue, env, read),
    b = evalRange(v.args[1] as TypedValue, env, read);
  const fits = (lo: number, hi: number): Range => (lo >= MIN && hi <= MAX ? [lo, hi] : FULL);
  switch (k) {
    case 'add':
      return fits(a[0] + b[0], a[1] + b[1]);
    case 'sub':
      return fits(a[0] - b[1], a[1] - b[0]);
    case 'mul': {
      const c = [a[0] * b[0], a[0] * b[1], a[1] * b[0], a[1] * b[1]];
      return fits(Math.min(...c), Math.max(...c));
    }
    case 'shl':
      return b[0] === b[1] && b[0] >= 0 && b[0] < 31 ? fits(a[0] * 2 ** b[0], a[1] * 2 ** b[0]) : FULL;
    case 'shr':
      return b[0] === b[1] && b[0] >= 0 && b[0] < 32 ? [a[0] >> b[0], a[1] >> b[0]] : FULL;
    case 'div':
      return b[0] > 0 ? clampRange(Math.min(Math.trunc(a[0] / b[0]), 0), Math.max(Math.trunc(a[1] / b[0]), 0)) : FULL;
    case 'rem':
      return b[0] > 0 ? clampRange(a[0] < 0 ? -(b[1] - 1) : 0, a[1] < 0 ? 0 : b[1] - 1) : FULL;
    case 'and':
      return a[0] >= 0 || b[0] >= 0 ? [0, Math.min(a[0] >= 0 ? a[1] : MAX, b[0] >= 0 ? b[1] : MAX)] : FULL;
  }
  return FULL;
}

/** the environment on one edge of a branch on `cond`: locals compared with something narrowed */
export function refine(cond: TypedValue, env: Env, taken: boolean): Env {
  if (cond.kind === 'eqz') return refine(cond.args[0] as TypedValue, env, !taken);
  if (!['lt', 'le', 'gt', 'ge'].includes(cond.kind)) return env;
  const [x, y] = cond.args as TypedValue[];
  const flip: Record<string, string> = { lt: 'gt', gt: 'lt', le: 'ge', ge: 'le' },
    neg: Record<string, string> = { lt: 'ge', ge: 'lt', le: 'gt', gt: 'le' };
  const op = taken ? cond.kind : neg[cond.kind];
  const m = new Map(env);
  const narrow = (local: number, op: string, r: Range) => {
    let [lo, hi] = m.get(local) ?? FULL;
    if (op === 'lt') hi = Math.min(hi, r[1] - 1);
    if (op === 'le') hi = Math.min(hi, r[1]);
    if (op === 'gt') lo = Math.max(lo, r[0] + 1);
    if (op === 'ge') lo = Math.max(lo, r[0]);
    m.set(local, lo > hi ? [lo, lo] : [lo, hi]);
  };
  if (x.kind === 'get') narrow(x.attrs.local, op, evalRange(y, env));
  if (y.kind === 'get') narrow(y.attrs.local, flip[op], evalRange(x, env));
  return m;
}
const rangeStep = (env: Env, s: TypedValue): Env => {
  if (s.kind !== 'set') return env;
  const m = new Map(env);
  m.set(s.attrs.local, evalRange(s.args[0] as TypedValue, env));
  return m;
};
// widening: after WIDEN_AFTER visits of a loop head, an end that moves jumps to the next of 0, +-2^k (k < 31), then to
// the limit; after ESCALATE_AFTER visits, straight to the limit. The thresholds alone take up to 31 rounds of a loop
// per bound, and nested loops multiply them (an inlined Candela kernel did not settle in 100000 visits).
const WIDEN_AFTER = 3,
  ESCALATE_AFTER = 12;
const THRESHOLDS = [MIN, ...Array.from({ length: 31 }, (_, k) => -(2 ** (30 - k))), 0, ...Array.from({ length: 31 }, (_, k) => 2 ** k), MAX];
const widenRange = (a: Range, b: Range): Range => [
  b[0] < a[0] ? [...THRESHOLDS].reverse().find(t => t <= b[0])! : b[0],
  b[1] > a[1] ? THRESHOLDS.find(t => t >= b[1])! : b[1],
];
const joinEnv = (a: Env | null, b: Env | null): Env | null => {
  if (!a) return b;
  if (!b) return a;
  const m = new Map<number, Range>();
  for (const [k, x] of a) {
    const y = b.get(k);
    m.set(k, y ? [Math.min(x[0], y[0]), Math.max(x[1], y[1])] : FULL);
  }
  for (const k of b.keys()) if (!a.has(k)) m.set(k, FULL);
  return m;
};
const equalEnv = (a: Env | null, b: Env | null) => {
  if (!a || !b) return a === b;
  if (a.size !== b.size) return false;
  for (const [k, x] of a) {
    const y = b.get(k);
    if (!y || y[0] !== x[0] || y[1] !== x[1]) return false;
  }
  return true;
};

export interface RangeView {
  /** the interval of local l just before statement s */
  at(s: TypedValue, l: number): Range;
  /** the interval of a tree evaluated just before statement s */
  of(s: TypedValue, v: TypedValue): Range;
}
/**
 * Intervals of i32 locals, forward; the graph the solver walks has a node for each block and one for each edge of a
 * two-way branch, whose transfer narrows the branch's condition (`refine`). Parameters start unknown (a bool [0, 1]),
 * other locals 0. Loop heads widen through powers of two after three visits, to the limits after twelve.
 */
export const ranges = tk.analysis('typed.ranges', (f: TypedFn): RangeView => {
  type Node = TypedBlock | { edge: true; from: TypedBlock; to: TypedBlock; taken: boolean; cond: TypedValue };
  const nodes: Node[] = [...blocksOf(f)];
  const succ = new Map<Node, Node[]>();
  for (const b of blocksOf(f)) {
    const t = b.terminator as TypedValue | null;
    if (t && t.kind === 'br' && t.targets![0] !== t.targets![1]) {
      const es = t.targets!.map((to: any, i: number) => ({ edge: true as const, from: b, to, taken: i === 0, cond: t.args[0] as TypedValue }));
      nodes.push(...es);
      succ.set(b, es);
      for (const e of es) succ.set(e, [e.to]);
    } else succ.set(b, (b.succs as TypedBlock[]).slice());
  }
  const locals = (f.meta.locals ?? []) as { param: boolean; type: string }[];
  const boundary: Env = new Map(locals.map((l, i) => [i, (l.param ? (l.type === 'bool' ? [0, 1] : FULL) : [0, 0]) as Range]));
  const visits = new Map<Node, number>();
  const r = tk.std.dataflow(tk.view.graph({ nodes, entry: f.entry as Node, succ: (n: Node) => succ.get(n) ?? [] }), {
    bottom: () => null as Env | null,
    join: joinEnv,
    equal: equalEnv,
    boundary,
    transfer: (n: Node, inn: Env | null) => {
      if (!inn) return null;
      if ('edge' in n) return refine(n.cond, inn, n.taken);
      const m = new Map(inn); // one copy per visit, not one per assignment
      for (const s of stmtsOf(n)) if (s.kind === 'set') m.set(s.attrs.local, evalRange(s.args[0] as TypedValue, m));
      return m;
    },
    widen: (old: Env | null, now: Env | null, n: Node) => {
      const k = (visits.get(n) ?? 0) + 1;
      visits.set(n, k);
      if (k <= WIDEN_AFTER || !old || !now) return now;
      // widen the join with what the head had: its intervals only grow, through the thresholds, and after
      // ESCALATE_AFTER visits straight to the limits
      const m = new Map(joinEnv(old, now)!);
      const limits = k > ESCALATE_AFTER;
      for (const [l, x] of m) {
        const o = old.get(l);
        if (o) m.set(l, limits ? [x[0] < o[0] ? MIN : x[0], x[1] > o[1] ? MAX : x[1]] : widenRange(o, x));
      }
      return m;
    },
  });
  // the environment before each statement, computed for a block when a query first needs it
  const envs = new Map<TypedBlock, Map<TypedValue, Env>>();
  const before = (s: TypedValue): Env | undefined => {
    const b = s.block as TypedBlock;
    let m = envs.get(b);
    if (!m) {
      m = new Map();
      let env: Env = (r.in(b) as Env | null) ?? new Map();
      for (const x of stmtsOf(b)) {
        m.set(x, env);
        env = rangeStep(env, x);
      }
      envs.set(b, m);
    }
    return m.get(s);
  };
  return {
    at: (s, l) => {
      const x = before(s)?.get(l);
      return x ? [x[0], x[1]] : FULL;
    },
    of: (s, v) => evalRange(v, before(s) ?? new Map()),
  };
});

// ------------------------------------------------------------------ single assignment
/** what defines an SSA name: a `set` (and its tree), a local's value at entry, or a phi at a join */
export interface SsaDef {
  local: number;
  kind: 'param' | 'init' | 'set' | 'phi';
  /** the block of a set or a phi; null for an entry definition */
  block: TypedBlock | null;
  stmt?: TypedValue;
}
export interface SsaPhi {
  name: string;
  local: number;
  /** predecessor (null: the entry) -> the name that reaches its end */
  args: Map<TypedBlock | null, string>;
}
export interface SsaView {
  names: Map<string, SsaDef>;
  phis: Map<TypedBlock, SsaPhi[]>;
  /** every `get` value in a reachable block -> the name it reads */
  uses: Map<TypedValue, string>;
  /** every `set` in a reachable block -> the name it defines */
  defs: Map<TypedValue, string>;
  /** immediate dominators (the entry's is null) */
  idom: Map<TypedBlock, TypedBlock | null>;
  frontier: Map<TypedBlock, TypedBlock[]>;
  dominates(a: TypedBlock, b: TypedBlock): boolean;
}
/**
 * The single-assignment view of a function (a fact, not an IR): phis for each local at the iterated dominance
 * frontier of its sets, plus a virtual entry definition of every local (so a loop at the entry gets phis), and
 * renaming by a preorder walk of the dominator tree. Names are `local.n`, `.0` the entry definition.
 */
export const ssa = tk.analysis('typed.ssa', (f: TypedFn): SsaView => {
  const dom = tk.std.dominators(f as any) as any;
  const blocks = (dom.rpo as TypedBlock[]).slice();
  const reach = new Set(blocks);
  const preds = new Map<TypedBlock, TypedBlock[]>(blocks.map(b => [b, []]));
  for (const b of blocks) for (const s of b.succs as TypedBlock[]) if (reach.has(s)) preds.get(s)!.push(b);
  const idom = new Map<TypedBlock, TypedBlock | null>(blocks.map(b => [b, b === f.entry ? null : (dom.idomOf(b) as TypedBlock)]));
  // the entry is a join of the virtual entry and its loop edges
  const predsOf = (b: TypedBlock): (TypedBlock | null)[] => (b === f.entry ? [null, ...preds.get(b)!] : preds.get(b)!);
  const frontier = new Map<TypedBlock, TypedBlock[]>(blocks.map(b => [b, []]));
  for (const b of blocks) {
    const ps = predsOf(b);
    if (ps.length < 2) continue;
    for (const p of ps) {
      if (p === null) continue;
      for (let r: TypedBlock | null = p; r && r !== idom.get(b); r = idom.get(r) ?? null) {
        const fr = frontier.get(r)!;
        if (!fr.includes(b)) fr.push(b);
        if (r === f.entry && b === f.entry) break;
      }
    }
  }
  const locals = (f.meta.locals ?? []) as { param: boolean }[];
  const names = new Map<string, SsaDef>(),
    phis = new Map<TypedBlock, SsaPhi[]>(),
    uses = new Map<TypedValue, string>(),
    defs = new Map<TypedValue, string>();
  const count = locals.map(() => 0);
  const fresh = (l: number, d: SsaDef) => {
    const n = `${l}.${count[l]++}`;
    names.set(n, d);
    return n;
  };
  // phis at the iterated frontier of each local's sets
  const phiAt = new Map<TypedBlock, Map<number, SsaPhi>>();
  locals.forEach((_, l) => {
    const work = blocks.filter(b => stmtsOf(b).some(s => s.kind === 'set' && s.attrs.local === l));
    const has = new Set<TypedBlock>();
    while (work.length) {
      const b = work.pop()!;
      for (const y of frontier.get(b)!)
        if (!has.has(y)) {
          has.add(y);
          const m = phiAt.get(y) ?? new Map();
          m.set(l, { name: '', local: l, args: new Map() });
          phiAt.set(y, m);
          work.push(y);
        }
    }
  });
  const stacks = locals.map((l, i) => [fresh(i, { local: i, kind: l.param ? 'param' : 'init', block: null })]);
  const top = (l: number) => stacks[l][stacks[l].length - 1];
  // the entry's phis take the entry definitions from the virtual entry
  const children = new Map<TypedBlock, TypedBlock[]>(blocks.map(b => [b, []]));
  for (const b of blocks) if (idom.get(b)) children.get(idom.get(b)!)!.push(b);
  const walk = (b: TypedBlock) => {
    const pushed: number[] = [];
    const ps = phiAt.get(b);
    if (ps) {
      if (b === f.entry) for (const [l, p] of ps) p.args.set(null, stacks[l][0]);
      for (const [l, p] of ps) {
        p.name = fresh(l, { local: l, kind: 'phi', block: b });
        stacks[l].push(p.name);
        pushed.push(l);
      }
      phis.set(b, [...ps.values()].sort((x, y) => x.local - y.local));
    }
    for (const s of stmtsOf(b)) {
      for (const t of stmtTrees(s)) for (const x of treeOf(t)) if (x.kind === 'get') uses.set(x, top(x.attrs.local));
      if (s.kind === 'set') {
        const n = fresh(s.attrs.local, { local: s.attrs.local, kind: 'set', block: b, stmt: s });
        defs.set(s, n);
        stacks[s.attrs.local].push(n);
        pushed.push(s.attrs.local);
      }
    }
    for (const sb of b.succs as TypedBlock[]) {
      const sp = phiAt.get(sb);
      if (sp) for (const [l, p] of sp) p.args.set(b, top(l));
    }
    for (const c of children.get(b)!) walk(c);
    for (const l of pushed) stacks[l].pop();
  };
  walk(f.entry as TypedBlock);
  return { names, phis, uses, defs, idom, frontier, dominates: (a, b) => dom.dominates(a, b) };
});
