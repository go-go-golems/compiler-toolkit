// numbers.ts — static number types of a whole program (CTK-JS-013 design-doc/01 §3.2, §3.4): what every ign value is known
// to be without a profile, so that whole/build.ts can keep it unboxed. No guess is made: a type here is a fact of JavaScript
// (`a - b` is a Number whatever a and b are) or of the closed world of a whole program (a function called only by
// direct calls has the parameters its call sites pass).
//
//   types        ⊥ (none yet) < int32 < number < any, and ⊥ < bool < any. int32: an integer in [-2^31, 2^31), never
//                -0 or NaN; number: any Number; bool: true or false; any: anything
//   the rules    §3.2's table: `-`, `*`, `/`, `%`, `**`, `++`, `--`, ToNumber give a Number whatever their
//                operands in the supported subset; unary `-` preserves BigInt; the bitwise operators an int32; `>>>` a Number; `+`
//                a Number only of two Numbers; the comparisons and tests a bool; a block parameter the join of its
//                incoming values; a closed function's declared parameter the join of its call sites' arguments; a
//                direct call its callee's result; a loop counter's `x + 1` under a dominating `x < m` (m an int32) an int32; an int32 sum
//                whose every use truncates (`| 0`) an int32 computed modulo 2^32
//   closed       a function whose closure is made at one `closure` op and is used only as the callee of calls that
//                resolve to it: directly, or through one immutable context slot every load of which is such a callee
//                (speculate.ts knownCallee). Nothing else can call it, so nothing else passes it arguments
//   direct       a function with a direct entry: every compiled function without `arguments` or a rest parameter
//
// The pass is an optimistic fixed point over the module: every value starts at ⊥ and only rises.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue, Block as TkBlock, Fn, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { declaredParams } from './ir.ts';
import type { IgnIR } from './ir.ts';
import { creationSites, knownCallee } from './speculate.ts';
import type { Rep } from './tjs.ts';

type V = AnyValue;
type Block = TkBlock<any>;
type AnyFn = Fn<any>;

export type NumType = 'none' | 'int32' | 'number' | 'bool' | 'any';

/** the least type above both */
export function join(a: NumType, b: NumType): NumType {
  if (a === b || b === 'none') return a;
  if (a === 'none') return b;
  if ((a === 'int32' && b === 'number') || (a === 'number' && b === 'int32')) return 'number';
  return 'any';
}

/** the representation of a type: int32, float64 for any other Number, bit for a boolean, tagged otherwise */
export const repOf = (t: NumType): Rep => (t === 'int32' ? 'int32' : t === 'number' ? 'float64' : t === 'bool' ? 'bit' : 'tagged');

/** a Number type: int32 or number */
export const isNum = (t: NumType): boolean => t === 'int32' || t === 'number';

/** an int32 constant: an integer of int32's range that is not -0 */
export const isInt32Constant = (x: number): boolean => Number.isInteger(x) && x >= -(2 ** 31) && x < 2 ** 31 && !Object.is(x, -0);

/** the operators whose result is a Number, for supported operands */
export const NUMBER_RESULT = new Set(['sub', 'mul', 'div', 'mod', 'exp', 'inc', 'dec', 'to_number', 'to_numeric']);
/** the operators whose result is an int32 */
export const INT32_RESULT = new Set(['bitand', 'bitor', 'bitxor', 'shl', 'sar', 'bitnot']);
/** the ops whose result is a boolean */
const BOOL_RESULT = new Set(['lt', 'gt', 'le', 'ge', 'eq', 'strict_eq', 'ref_eq', 'not', 'to_boolean', 'is', 'for_in_continue']);

export interface NumberTypes {
  /** the type of an ign value */
  of(v: V): NumType;
  /** the function a call's (or a construction's: CTK-JS-017 D6) callee is known to be (directly a closure op, or
   * knownCallee), when it is compiled */
  callees: Map<V, string>;
  /** the functions with a direct entry */
  direct: Set<string>;
  /** the closed functions (§3.4): called only by direct calls */
  closed: Set<string>;
  /** the declared parameters' types of each function with a direct entry (any unless closed) */
  params: Map<string, NumType[]>;
  /** the result type of each function with a direct entry */
  results: Map<string, NumType>;
  /** the values a profile narrowed (CTK-JS-014, narrow.ts): the type each has without the narrowing. Each is guarded
   * where it is defined (whole/build.ts) */
  narrowed: Map<V, NumType>;
  /** the calls a profile saw go to functions of the program (CTK-JS-017 D3, narrow.ts): their names, the most frequent
   * first. Each compares its callee with each function's closures and calls the one it is directly, else calls it
   * generically; its result has the join of the functions' result types */
  guardedCallees: Map<V, string[]>;
  /** the calls a profile saw run often (narrow.ts): their direct calls are inlined (CTK-JS-017 D4) */
  hotCalls: Set<V>;
}

export interface NumberTypeOptions {
  /** the types whose parameters and results this one keeps: a direct entry's signature is the static types', so that
   * a caller's generic region never passes an argument the callee would have to guard (CTK-JS-012 design-doc/01 §5.9) */
  base?: NumberTypes;
  /** a narrower type than t for v, from a profile (narrow.ts) */
  narrow?: (v: V, t: NumType) => NumType;
  /** the functions a call's profile saw it call, when its callee is not known (narrow.ts) */
  callTargets?: (call: V) => string[] | null;
  /** whether a profile saw a call run often (narrow.ts) */
  hotCall?: (call: V) => boolean;
}

/** The types of every value of a program's functions; `skip`: functions that are not compiled (refused). */
export function numberTypes(module: ModuleOf<IgnIR>, skip: ReadonlySet<string> = new Set(), opts: NumberTypeOptions = {}): NumberTypes {
  const { base, narrow, callTargets, hotCall } = opts;
  const fns = module.fns.filter(f => !skip.has(f.name));
  const byName = new Map(fns.map(f => [f.name, f]));
  const sites = creationSites(module);
  const direct = new Set(fns.filter(f => !f.meta.argv && !f.meta.resumeKind && f !== module.fns[0]).map(f => f.name));
  // the ctx_new op whose context a context value is, when it is known (a ctx_new, or a function's own context when the
  // function is made at one site); the parent of a context is the context its ctx_new extends
  const contextOf = (c: V, depth: number): V | null => {
    let x: V | null = c;
    if (x.kind === 'context') {
      const site = sites.get(x.fn.name);
      x = (x.args[0] as V) === x.fn.params[0] && site ? site.context : null;
    }
    if (!x || x.kind !== 'ctx_new') return null;
    return depth === 0 ? x : contextOf(x.args[0] as V, depth - 1);
  };
  /** whether a context access may be to slot `slot` of contexts made by `ctx` */
  const mayBe = (access: V, ctx: V): boolean => {
    const at = contextOf(access.args[0] as V, access.attrs.depth as number);
    return at === null || at === ctx;
  };
  const ctxSetsAll = module.fns.flatMap(f => f.values('ctx_set') as V[]);
  /** an immutable slot's closure: the load's context is known, and exactly one store of that slot may write to it (V8
   * marks a slot immutable when nothing assigns it again) */
  const slotCallee = (load: V): string | null => {
    if (load.kind !== 'ctx_get' || !load.attrs.immutable) return null;
    const ctx = contextOf(load.args[0] as V, load.attrs.depth as number);
    if (!ctx) return null;
    const stores = ctxSetsAll.filter(x => x.attrs.slot === load.attrs.slot && mayBe(x, ctx));
    if (stores.length !== 1 || contextOf(stores[0].args[0] as V, stores[0].attrs.depth as number) !== ctx) return null;
    const stored = stores[0].args[1] as V;
    return stored.kind === 'closure' ? (stored.attrs.target as string) : null;
  };
  // ---- known callees
  const callees = new Map<V, string>();
  const guardedCallees = new Map<V, string[]>();
  const hotCalls = new Set<V>();
  for (const f of fns)
    for (const c of f.values('call') as V[]) {
      const callee = c.args[0] as V;
      // a closure op's value, the function's own closure (a named function expression calling itself), or knownCallee's
      const target = callee.kind === 'closure' ? (callee.attrs.target as string) : callee === f.params[0] ? f.name : (slotCallee(callee) ?? knownCallee(c, sites));
      if (hotCall?.(c)) hotCalls.add(c);
      if (target && byName.has(target)) callees.set(c, target);
      else if (callTargets) {
        const guessed = callTargets(c);
        if (guessed && guessed.every(t => byName.has(t))) guardedCallees.set(c, guessed);
      }
    }
  // `new F` (CTK-JS-017 D6): F a closure op's or an immutable slot's, or the functions a profile saw constructed
  for (const f of fns)
    for (const c of (f.values() as V[]).filter(x => x.kind === 'construct')) {
      const callee = c.args[0] as V;
      const target = callee.kind === 'closure' ? (callee.attrs.target as string) : slotCallee(callee);
      if (hotCall?.(c)) hotCalls.add(c);
      if (target && byName.has(target)) callees.set(c, target);
      else if (callTargets) {
        const guessed = callTargets(c);
        if (guessed && guessed.every(t => byName.has(t))) guardedCallees.set(c, guessed);
      }
    }
  // ---- closed functions
  const closed = new Set<string>();
  const onlyCallee = (x: V, target: string): boolean =>
    (x.uses as V[]).every(u => u.kind === 'throw_if_hole' || (u.kind === 'call' && u.args[0] === x && u.args.indexOf(x, 1) < 0 && callees.get(u) === target));
  const closures = new Map<string, V[]>();
  for (const f of module.fns) for (const c of f.values('closure') as V[]) closures.set(c.attrs.target, [...(closures.get(c.attrs.target) ?? []), c]);
  const ctxGets = new Map<number, V[]>();
  const ctxSets = new Map<number, V[]>();
  for (const f of module.fns) {
    for (const g of f.values('ctx_get') as V[]) ctxGets.set(g.attrs.slot, [...(ctxGets.get(g.attrs.slot) ?? []), g]);
    for (const s of f.values('ctx_set') as V[]) ctxSets.set(s.attrs.slot, [...(ctxSets.get(s.attrs.slot) ?? []), s]);
  }
  for (const name of direct) {
    const f = byName.get(name)!;
    const made = closures.get(name) ?? [];
    if (made.length !== 1) continue;
    const c = made[0];
    // the function's own closure (a named function expression's name) is used only for its context
    if (!((f.params[0] as V).uses as V[]).every(u => u.kind === 'context' || (u.kind === 'call' && u.args[0] === f.params[0] && u.args.indexOf(f.params[0], 1) < 0))) continue;
    let ok = true;
    for (const u of c.uses as V[]) {
      if (u.kind === 'call' && u.args[0] === c && u.args.indexOf(c, 1) < 0 && callees.get(u) === name) continue;
      if (u.kind === 'ctx_set' && u.args[1] === c && u.args[0] !== c && (u.args[0] as V).kind === 'ctx_new' && u.attrs.depth === 0) {
        const slot = u.attrs.slot as number;
        const ctx = u.args[0] as V;
        if ((ctxSets.get(slot) ?? []).filter(x => mayBe(x, ctx)).length !== 1 || !(ctxGets.get(slot) ?? []).every(g => !mayBe(g, ctx) || onlyCallee(g, name))) ok = false;
        continue;
      }
      ok = false;
    }
    if (ok) closed.add(name);
  }
  // a profile's target that is closed cannot be what a call through an unknown callee calls (a stale profile: its
  // closure now reaches only its own direct calls): no direct call to it, and the call's result is not its result.
  // whole/build.ts dispatches exactly the calls left here, to exactly these targets, and the rule below types exactly those
  for (const [c, targets] of guardedCallees) {
    const open = targets.filter(t => !closed.has(t));
    if (open.length) guardedCallees.set(c, open);
    else guardedCallees.delete(c);
  }
  // ---- the fixed point
  const types = new Map<V, NumType>();
  const params = new Map<string, NumType[]>();
  const results = new Map<string, NumType>();
  for (const name of direct) {
    params.set(name, base ? [...base.params.get(name)!] : declaredParams(byName.get(name)!).map(() => (closed.has(name) ? 'none' : 'any')));
    results.set(name, base ? base.results.get(name)! : 'none');
  }
  const narrowed = new Map<V, NumType>();
  // a declared parameter: its signature's type, narrowed once (its signature does not change with a base)
  const paramTypes = new Map<V, NumType>();
  const paramIndex = new Map<V, [string, number]>();
  for (const name of direct) declaredParams(byName.get(name)!).forEach((p, i) => paramIndex.set(p as V, [name, i]));
  const of = (v: V): NumType => {
    if (v.kind === 'param') {
      const at = paramIndex.get(v);
      const t = at ? params.get(at[0])![at[1]] : 'any';
      if (!narrow || (at && !base)) return t;
      let n = paramTypes.get(v);
      if (n === undefined) {
        paramTypes.set(v, (n = narrow(v, t)));
        if (n !== t) narrowed.set(v, t);
      }
      return n;
    }
    return types.get(v) ?? 'none';
  };
  // every narrowed parameter known before the fixed point, also those no value's rule reads
  if (narrow) for (const f of fns) for (const p of declaredParams(f)) of(p as V);
  // a loop counter's increment: `x + 1` where a dominating branch knows x < m for an int32 m (so x + 1 <= 2^31 - 1)
  // is an int32 when x is one (CTK-JS-013 design-doc/01 §3.2: `for (let i = 0; i < n; i++)`)
  const doms = new Map(fns.map(f => [f, tk.std.dominators(f)]));
  const below = (v: V, x: V): boolean => {
    const d = doms.get(v.fn)!;
    for (let blk: Block | null = v.block as Block; blk; blk = d.idomOf(blk) as Block | null) {
      const preds = blk.preds as Block[];
      if (preds.length !== 1) continue;
      const t = preds[0].terminator as V;
      if (t.kind !== 'br' || (t.edges[0] as { block: Block }).block !== blk || (t.edges[1] as { block: Block }).block === blk) continue;
      const c = t.own[0] as V;
      const [l, r] = c.args as V[];
      if (c.kind === 'lt' && l === x && of(r) === 'int32') return true;
      if (c.kind === 'gt' && r === x && of(l) === 'int32') return true;
      if (c.kind === 'le' && l === x && (r.kind === 'smi' || r.kind === 'num') && r.attrs.value < 2 ** 31 - 1) return true;
    }
    return false;
  };
  // an int32 sum whose every use truncates it (`(s + a - b) | 0`): computed modulo 2^32, which is what ToInt32 of the
  // exact sum gives, so an int32 too (CTK-JS-012 §5.2's truncation row). The exact sum of at most 4 such steps is below
  // 2^35, where doubles are exact
  const TRUNCATING = new Set(['bitand', 'bitor', 'bitxor', 'shl', 'sar', 'shr', 'bitnot']);
  // (a sum used by another sum: that one must be such an int32 too, else it would read the wrapped value as a double;
  // types only rise, so at the fixed point a use that became a double makes this one a double as well)
  const truncated = (v: V, depth = 0): boolean =>
    depth < 4 && (v.uses as V[]).every(u => TRUNCATING.has(u.kind) || ((u.kind === 'add' || u.kind === 'sub') && (of(u) === 'none' || of(u) === 'int32') && truncated(u, depth + 1)));
  const rule = (v: V): NumType => {
    const k = v.kind;
    const a = (i: number) => of(v.args[i] as V);
    if (k === 'smi') return 'int32';
    if (k === 'num') return isInt32Constant(v.attrs.value) ? 'int32' : 'number';
    if (k === 'oddball') return v.attrs.which === 'true' || v.attrs.which === 'false' ? 'bool' : 'any';
    if ((k === 'add' || k === 'sub') && a(0) === 'int32' && a(1) === 'int32' && truncated(v)) return 'int32';
    if (k === 'add') {
      const [x, y] = [a(0), a(1)];
      if (x === 'none' || y === 'none') return 'none';
      return isNum(x) && isNum(y) ? 'number' : 'any';
    }
    if ((k === 'to_number' || k === 'to_numeric') && a(0) === 'int32') return 'int32';
    if (k === 'inc' && a(0) === 'int32' && below(v, v.args[0] as V)) return 'int32';
    if (k === 'neg') return a(0) === 'none' ? 'none' : isNum(a(0)) ? 'number' : 'any';
    if (NUMBER_RESULT.has(k) || k === 'shr') return 'number';
    if (INT32_RESULT.has(k)) return 'int32';
    if (BOOL_RESULT.has(k)) return 'bool';
    if (k === 'call') {
      const known = callees.get(v);
      if (known) return direct.has(known) ? results.get(known)! : 'any';
      // the targets' results joined (the generic fallback's value is guarded to it: whole/build.ts)
      const targets = guardedCallees.get(v);
      return targets ? targets.reduce<NumType>((t, x) => join(t, direct.has(x) ? results.get(x)! : 'any'), 'none') : 'any';
    }
    return 'any';
  };
  const incoming = (blk: Block, j: number): V[] => {
    const out: V[] = [];
    for (const pred of blk.preds as Block[]) for (const e of (pred.terminator as V).edges as { block: Block; args: V[] }[]) if (e.block === blk) out.push(e.args[j]);
    return out;
  };
  const orders = new Map(fns.map(f => [f, tk.std.depthFirst(f).rpo as Block[]]));
  for (let changed = true; changed; ) {
    changed = false;
    const raise = (v: V, t: NumType): void => {
      const old = types.get(v) ?? 'none';
      const n = join(old, t);
      if (n !== old) {
        types.set(v, n);
        changed = true;
      }
    };
    for (const f of fns) {
      for (const blk of orders.get(f)!) {
        (blk.params as V[]).forEach((p, j) => {
          for (const x of incoming(blk, j)) raise(p, of(x));
        });
        for (const v of blk.values() as V[]) {
          if (v.kind === 'arg') continue;
          if (v.kind === 'ret' && direct.has(f.name) && !base) {
            const r = join(results.get(f.name)!, of(v.own[0] as V));
            if (r !== results.get(f.name)) {
              results.set(f.name, r);
              changed = true;
            }
          }
          if (v.kind === 'call') {
            const target = callees.get(v);
            if (target && closed.has(target) && !base) {
              const ps = params.get(target)!;
              ps.forEach((t, i) => {
                const n = join(t, 2 + i < v.args.length ? of(v.args[2 + i] as V) : 'any');
                if (n !== t) {
                  ps[i] = n;
                  changed = true;
                }
              });
            }
          }
          const r = rule(v);
          const n = narrow ? narrow(v, r) : r;
          if (n !== r) narrowed.set(v, r);
          else narrowed.delete(v);
          raise(v, n);
        }
      }
    }
  }
  return { of, callees, direct, closed, params, results, narrowed, guardedCallees, hotCalls };
}
