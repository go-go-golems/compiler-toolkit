// speed-guards.ts — the analyses behind `copies` and `guards` (the workbench's src/typed/guards.ts, IRWB-037-G), on
// the toolkit's single-assignment view (analyses.ts `ssa`):
//
//   copyReads   `copies`   a read of a copy `x = y` becomes a read of `y` while `y` still holds that value
//   guardPlan   `guards`   a check that dominating branches already decide becomes a jump; `x / 2^k` and `x % 2^k`
//                          with `x` proven non-negative become a shift and a mask
//
// Both walk the dominator tree with scoped facts about SSA names. An SSA name has one value per activation of its
// definition, and a block dominated by a definition, or by a branch edge, is reached only after it with no newer
// activation in between; so "`y.2` is what `y` holds here" and "`state.3` is in [0, 8]" are true wherever the walk
// has them in scope. (The workbench's ScopedMap and walkDominatorTree are a small scoped map with an undo log here.)

import { isPure, metaOf, stmtsOf, treeOf, typeClass, typeOf, type TypedBlock, type TypedFn, type TypedValue } from '../ir.ts';
import { evalRange, MAX, MIN, stmtTrees, type Range, type SsaView } from './analyses.ts';

const FULL: Range = [MIN, MAX];

/** a map with scopes: `enter` opens one, `leave` undoes every set made since */
class Scoped<K, V> {
  private m = new Map<K, V>();
  private log: [K, boolean, V | undefined][] = [];
  private marks: number[] = [];
  get(k: K): V | undefined {
    return this.m.get(k);
  }
  set(k: K, v: V): void {
    this.log.push([k, this.m.has(k), this.m.get(k)]);
    this.m.set(k, v);
  }
  enter(): void {
    this.marks.push(this.log.length);
  }
  leave(): void {
    const at = this.marks.pop()!;
    while (this.log.length > at) {
      const [k, had, v] = this.log.pop()!;
      if (had) this.m.set(k, v as V);
      else this.m.delete(k);
    }
  }
}

/** the dominator-tree children of each block, in the function's block order (reachable blocks only) */
function domChildren(f: TypedFn, ssa: SsaView): Map<TypedBlock, TypedBlock[]> {
  const kids = new Map<TypedBlock, TypedBlock[]>();
  for (const b of f.blocks as TypedBlock[]) {
    const d = ssa.idom.get(b);
    if (!d) continue;
    if (!kids.has(d)) kids.set(d, []);
    kids.get(d)!.push(b);
  }
  return kids;
}
/** walk the dominator tree from the entry, preorder, with the scoped maps opened and closed around each subtree */
function walkDom(f: TypedFn, ssa: SsaView, scopes: Scoped<any, any>[], visit: (b: TypedBlock) => void): void {
  const kids = domChildren(f, ssa);
  const go = (b: TypedBlock) => {
    for (const s of scopes) s.enter();
    visit(b);
    for (const c of kids.get(b) ?? []) go(c);
    for (const s of scopes) s.leave();
  };
  go(f.entry as TypedBlock);
}

// ------------------------------------------------------------------ copies
/**
 * For a copy `x = y` (the whole value is a read of `y`), a read of that `x` is replaced by a read of `y` wherever the
 * name of `y` the copy read is still `y`'s current name. Returns the plan: `get` value -> the local to read instead.
 * `whole` restricts it to copies all of whose reads can go (and no phi takes); off in `speed`, as in the workbench.
 */
export function copyReads(f: TypedFn, ssa: SsaView, whole = false): Map<TypedValue, number> {
  const plan = new Map<TypedValue, number>();
  const locals = metaOf(f).locals;
  const sourceOf = (name: string): { local: number; name: string } | undefined => {
    const d = ssa.names.get(name);
    if (!d || d.kind !== 'set') return undefined;
    const v = d.stmt!.args[0] as TypedValue;
    if (v.kind !== 'get') return undefined;
    const from = ssa.uses.get(v);
    if (from === undefined) return undefined;
    if (typeClass(locals[d.local].type) !== typeClass(locals[v.attrs.local].type)) return undefined;
    return { local: v.attrs.local, name: from };
  };
  const reads = new Map<string, number>(),
    intoPhi = new Set<string>();
  for (const n of ssa.uses.values()) reads.set(n, (reads.get(n) ?? 0) + 1);
  for (const ps of ssa.phis.values()) for (const phi of ps) for (const a of phi.args.values()) intoPhi.add(a);
  const through = new Map<string, TypedValue[]>();
  const current = new Scoped<number, string>();
  for (const [name, d] of ssa.names) if (d.block === null) current.set(d.local, name);
  const visit = (v: TypedValue) => {
    if (v.kind === 'get') {
      const name = ssa.uses.get(v) ?? '';
      const src = sourceOf(name);
      if (src && current.get(src.local) === src.name) {
        plan.set(v, src.local);
        if (!through.has(name)) through.set(name, []);
        through.get(name)!.push(v);
      }
      return;
    }
    for (const a of v.args) visit(a as TypedValue);
  };
  walkDom(f, ssa, [current], b => {
    for (const phi of ssa.phis.get(b) ?? []) current.set(phi.local, phi.name);
    for (const s of stmtsOf(b)) {
      stmtTrees(s).forEach(visit);
      if (s.kind === 'set') current.set(s.attrs.local, ssa.defs.get(s)!);
    }
  });
  if (whole)
    for (const [name, gets] of through)
      if (intoPhi.has(name) || gets.length !== reads.get(name)) for (const g of gets) plan.delete(g);
  return plan;
}

// ------------------------------------------------------------------ guards
const NEGATE: Record<string, string> = { lt: 'ge', ge: 'lt', le: 'gt', gt: 'le', eq: 'ne', ne: 'eq', ltu: 'geu', geu: 'ltu' };
const FLIP: Record<string, string> = { lt: 'gt', gt: 'lt', le: 'ge', ge: 'le', eq: 'eq', ne: 'ne' };

/** whether `a op b` holds for every pair of values in the two intervals (true), for none (false), or neither */
export function decideCompare(op: string, a: Range, b: Range): boolean | undefined {
  switch (op) {
    case 'lt':
      return a[1] < b[0] ? true : a[0] >= b[1] ? false : undefined;
    case 'le':
      return a[1] <= b[0] ? true : a[0] > b[1] ? false : undefined;
    case 'gt':
      return a[0] > b[1] ? true : a[1] <= b[0] ? false : undefined;
    case 'ge':
      return a[0] >= b[1] ? true : a[1] < b[0] ? false : undefined;
    case 'eq':
      return a[0] === a[1] && b[0] === b[1] && a[0] === b[0] ? true : a[1] < b[0] || b[1] < a[0] ? false : undefined;
    case 'ne': {
      const e = decideCompare('eq', a, b);
      return e === undefined ? undefined : !e;
    }
    // unsigned order is signed order when both sides are known to be non-negative
    case 'ltu':
      return a[0] >= 0 && b[0] >= 0 ? decideCompare('lt', a, b) : undefined;
    case 'geu':
      return a[0] >= 0 && b[0] >= 0 ? decideCompare('ge', a, b) : undefined;
  }
  return undefined;
}

/** the interval of `x` given `x op y` with `y` in `r`, starting from `cur`; undefined when nothing is left */
export function narrowBy(op: string, cur: Range, r: Range): Range | undefined {
  let [lo, hi] = cur;
  switch (op) {
    case 'lt':
      if (r[1] === MIN) return undefined;
      hi = Math.min(hi, r[1] - 1);
      break;
    case 'le':
      hi = Math.min(hi, r[1]);
      break;
    case 'gt':
      if (r[0] === MAX) return undefined;
      lo = Math.max(lo, r[0] + 1);
      break;
    case 'ge':
      lo = Math.max(lo, r[0]);
      break;
    case 'eq':
      lo = Math.max(lo, r[0]);
      hi = Math.min(hi, r[1]);
      break;
    case 'ne':
      if (r[0] === r[1]) {
        if (lo === r[0]) lo++;
        if (hi === r[0]) hi--;
      }
      break;
    case 'ltu':
      // x <u y with y >= 0: x is not negative (it would be above 2^31 unsigned) and below y
      if (r[0] < 0) return cur;
      lo = Math.max(lo, 0);
      hi = Math.min(hi, r[1] - 1);
      break;
    case 'geu':
      // x >=u y with both non-negative is x >= y
      if (lo < 0 || r[0] < 0) return cur;
      lo = Math.max(lo, r[0]);
      break;
    default:
      return cur;
  }
  return lo > hi ? undefined : [lo, hi];
}

export interface DecidedCheck {
  /** the branch */
  stmt: TypedValue;
  /** the block it always goes to */
  to: TypedBlock;
  value: boolean;
  note: string;
}
export interface ReducedDivision {
  /** the div or rem */
  value: TypedValue;
  op: 'div' | 'rem';
  divisor: number;
  note: string;
}
export interface GuardPlan {
  checks: DecidedCheck[];
  divisions: ReducedDivision[];
  /** phi names with a bound from induction, for tests */
  counters: Map<string, Range>;
}

/** how far a name's interval is looked up through the expressions that define it */
const DEPTH = 4;
const isPow2 = (n: number) => n > 0 && (n & (n - 1)) === 0;
const isTrap = (b: TypedBlock) => {
  const ss = stmtsOf(b);
  return ss.length > 0 && ss[0].kind === 'trap';
};

/**
 * What dominating branches decide in `f`. A fact is an interval for an SSA name, set on entering a block whose only
 * predecessor ends in a `br` (the branch's outcome on that edge holds in the block and in everything it dominates). A
 * name with no fact has the interval of its definition: a parameter's type, 0 for an initial value, and for `x = e`
 * the interval of `e` under the current facts (evalRange), DEPTH definitions deep. A phi is full, except a counter:
 * `q = phi(a, n)` with `n = q + k` the only other argument, k > 0, `a` defined strictly before the phi's block, and
 * the facts at the increment bounding `q` by MAX - k, gives `q >= lo(a)` (likewise downwards). The bounds come from a
 * first walk in which every phi is full; a second walk finds the checks (a `br` with a trap arm, or any `br` with
 * `all`, whose pure condition the intervals decide) and the divisions (`x / 2^k`, `x % 2^k` with `x >= 0`).
 */
export function guardPlan(f: TypedFn, ssa: SsaView, all = false): GuardPlan {
  const checks: DecidedCheck[] = [],
    divisions: ReducedDivision[] = [],
    counters = new Map<string, Range>();
  const locals = metaOf(f).locals;
  const preds = new Map<TypedBlock, TypedBlock[]>();
  for (const b of f.blocks as TypedBlock[])
    for (const s of b.succs as TypedBlock[]) {
      if (!preds.has(s)) preds.set(s, []);
      preds.get(s)!.push(b);
    }
  const phiOf = new Map<string, { block: TypedBlock; args: string[] }>();
  for (const [block, ps] of ssa.phis) for (const phi of ps) phiOf.set(phi.name, { block, args: [...new Set(phi.args.values())] });
  const strictlyDominates = (a: TypedBlock | null, b: TypedBlock): boolean => {
    if (a === b) return false;
    if (a === null) return true;
    for (let x = ssa.idom.get(b); x; x = ssa.idom.get(x)) if (x === a) return true;
    return false;
  };

  let facts = new Scoped<string, Range>();
  /** the interval of a name; `plain` ignores the branch facts */
  const ofName = (name: string | undefined, depth: number, plain = false): Range => {
    if (name === undefined) return FULL;
    const fact = plain ? undefined : facts.get(name);
    const d = ssa.names.get(name)!;
    let base: Range = FULL;
    if (d.kind === 'init') base = [0, 0];
    else if (d.kind === 'param') base = locals[d.local].type === 'bool' ? [0, 1] : FULL;
    else if (d.kind === 'phi') base = counters.get(name) ?? FULL;
    else if (d.kind === 'set' && depth > 0) base = ofValue(d.stmt!.args[0] as TypedValue, depth - 1, plain);
    if (!fact) return base;
    const lo = Math.max(base[0], fact[0]),
      hi = Math.min(base[1], fact[1]);
    return lo <= hi ? [lo, hi] : fact;
  };
  const ofValue = (v: TypedValue, depth = DEPTH, plain = false): Range =>
    evalRange(v, new Map(), get => ofName(ssa.uses.get(get), depth, plain));

  /** a condition as a comparison, with `taken` folded in */
  const asCompare = (cond: TypedValue, taken: boolean): { op: string; x: TypedValue; y?: TypedValue } | undefined => {
    let v = cond;
    while (v.kind === 'eqz') {
      v = v.args[0] as TypedValue;
      taken = !taken;
    }
    if (typeOf(v) === 'f32') return undefined;
    if (v.kind === 'get') return { op: taken ? 'ne' : 'eq', x: v };
    if (!NEGATE[v.kind]) return undefined;
    const [x, y] = v.args as TypedValue[];
    if (typeOf(x) === 'f32' || typeOf(y) === 'f32') return undefined;
    return { op: taken ? v.kind : NEGATE[v.kind], x, y };
  };
  const ZERO: Range = [0, 0];
  const narrow = (v: TypedValue, op: string, r: Range) => {
    if (v.kind !== 'get' || typeOf(v) === 'f32') return;
    const name = ssa.uses.get(v);
    if (name === undefined) return;
    const cur = ofName(name, DEPTH);
    const next = narrowBy(op, cur, r);
    if (!next || (next[0] === cur[0] && next[1] === cur[1])) return;
    facts.set(name, next);
  };
  const assume = (branch: TypedValue, taken: boolean) => {
    const c = asCompare(branch.args[0] as TypedValue, taken);
    if (!c) return;
    const rx = ofValue(c.x),
      ry = c.y ? ofValue(c.y) : ZERO;
    narrow(c.x, c.op, ry);
    if (c.y && FLIP[c.op]) narrow(c.y, FLIP[c.op], rx);
  };
  const enterEdge = (b: TypedBlock) => {
    const ps = preds.get(b) ?? [];
    if (ps.length !== 1 || ps[0] === b || b === f.entry) return;
    const t = ps[0].terminator as TypedValue | null;
    if (t && t.kind === 'br' && t.targets![0] !== t.targets![1]) assume(t, t.targets![0] === b);
  };
  const walk = (visit: (b: TypedBlock) => void) => {
    facts = new Scoped();
    walkDom(f, ssa, [facts], b => {
      enterEdge(b);
      visit(b);
    });
  };

  // walk 1: counters. `n = q + k` where q is a phi whose other argument is defined before the loop
  const found = new Map<string, Range>();
  walk(b => {
    for (const s of stmtsOf(b)) {
      if (s.kind !== 'set') continue;
      const v = s.args[0] as TypedValue;
      if (v.kind !== 'add' && v.kind !== 'sub') continue;
      const [x, y] = v.args as TypedValue[];
      const get = x.kind === 'get' ? x : v.kind === 'add' && y.kind === 'get' ? y : undefined,
        step = get === x ? y : x;
      if (!get || typeOf(get) === 'f32' || step.kind !== 'const') continue;
      const k = v.kind === 'sub' ? -step.attrs.value : step.attrs.value;
      const q = ssa.uses.get(get),
        phi = q === undefined ? undefined : phiOf.get(q);
      const n = ssa.defs.get(s)!;
      if (!phi || !k || phi.args.length !== 2 || !phi.args.includes(n)) continue;
      const a = phi.args.find(z => z !== n)!;
      if (a === q || !strictlyDominates(ssa.names.get(a)!.block, phi.block)) continue;
      const at = ofValue(get),
        start = ofName(a, DEPTH, true);
      const bound: Range = found.get(q!) ?? [MIN, MAX];
      if (k > 0 && at[1] <= MAX - k) bound[0] = Math.max(bound[0], start[0]);
      if (k < 0 && at[0] >= MIN - k) bound[1] = Math.min(bound[1], start[1]);
      if (bound[0] !== MIN || bound[1] !== MAX) found.set(q!, bound);
    }
  });
  for (const [q, r] of found) counters.set(q, r);

  // walk 2: checks and divisions
  walk(b => {
    for (const s of stmtsOf(b))
      for (const root of stmtTrees(s))
        for (const v of treeOf(root)) {
          if (v.kind !== 'div' && v.kind !== 'rem') continue;
          const d = v.args[1] as TypedValue;
          if (d.kind !== 'const' || !isPow2(d.attrs.value)) continue;
          const r = ofValue(v.args[0] as TypedValue);
          if (r[0] < 0) continue;
          divisions.push({
            value: v,
            op: v.kind,
            divisor: d.attrs.value,
            note: `x ${v.kind === 'div' ? '/' : '%'} ${d.attrs.value} with x in [${r[0]}, ${r[1]}]`,
          });
        }
    const last = b.terminator as TypedValue | null;
    if (!last || last.kind !== 'br') return;
    const [T, E] = last.targets as TypedBlock[];
    if (T === E) return;
    if (!all && !isTrap(T) && !isTrap(E)) return;
    const cond = last.args[0] as TypedValue;
    if (!isPure(cond)) return;
    const c = asCompare(cond, true);
    if (!c) return;
    const rx = ofValue(c.x),
      ry = c.y ? ofValue(c.y) : ZERO;
    const value = decideCompare(c.op, rx, ry);
    if (value === undefined) return;
    checks.push({ stmt: last, to: value ? T : E, value, note: `always ${value}: ${c.op}([${rx[0]}, ${rx[1]}], [${ry[0]}, ${ry[1]}])` });
  });
  return { checks, divisions, counters };
}
