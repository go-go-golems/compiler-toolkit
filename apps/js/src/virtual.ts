// virtual.ts — virtual objects (CTK-JS-017 design-doc/01 §4.2, D7): after tjs inlining (inline.ts), a new object of the
// speculative region that does not escape is replaced by an SSA value per key, and made real only where a bailout needs
// it. Accesses still have keys here (named_load, named_store); after lowering they are run-time IC data that no pass can
// see through (§4.1).
//
//   candidates    `empty_object` (`{}` and literals of at most four properties) and `new_receiver` (`new F`'s object,
//                 whole.ts D6), each followed by its addition guard (whole.ts speculativeObject)
//   uses kept     named_store into it (not of it), named_load of a key it has, a bailout state (materialized there), and
//                 any use in the generic region of an inlined copy (reached only through bailouts: materialized where
//                 the bailouts enter it, then threaded through its blocks)
//   escapes       anything else: a call's argument, a store of it into another object, a return, a comparison, a block
//                 parameter, a load of a key it does not have (a prototype lookup): it stays real (the whole-function
//                 rule; no partial escape analysis, Q5)
//   shape         its keys in order, the same on every path (a forward dataflow over the blocks its allocation
//                 dominates); a definition (an object literal's) or an assignment of a key it does not have adds the key,
//                 an assignment of one it has overwrites it
//   additions     an assignment that adds a key relies on the prototype chain having no setter or read-only property of
//                 it: the addition guard after the allocation checks each such key (an entry per key at the current
//                 epoch, CheckAddition on a miss) and bails out before the allocation when one fails. So that nothing can
//                 change the chain between the guard and the addition, the path from the allocation to each addition is
//                 straight (blocks of one predecessor) and has only ops that run no JavaScript (SAFE)
//   fields        each key's value an SSA value (the stored tagged value; block parameters where paths join), so a load
//                 of a field the code stored is the stored value, and the guard after it folds (inline.ts simplify)
//   materialized  at a bailout whose state holds the object, or whose generic region uses it: the state takes the field
//                 values (and the constructor) in the object's place, and the resume block makes the object again (the
//                 allocation, then a definition per key in order: the runtime's own paths, field representations
//                 included) and goes on with it. A bailout never comes back to the speculative region (inline.ts), so
//                 one object is made per path at most

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block as TkBlock, Fn } from '@go-go-golems/compiler-toolkit';
import { removeUnreached, simplify } from './inline.ts';
import { ARG_REP } from './tjs.ts';
import type { ModuleOf } from '@go-go-golems/compiler-toolkit';
import type { TjsIR } from './tjs.ts';

type V = AnyValue;
type Block = TkBlock<any>;
type AnyFn = Fn<any>;
type B = AnyBuilder & Record<string, any>;

export interface VirtualStats {
  /** new objects of speculative regions */
  candidates: number;
  /** made virtual */
  virtual: number;
  /** left real, by why */
  real: Map<string, number>;
}

/** the ops between an allocation and an addition that cannot change a prototype chain: no JavaScript runs in them */
const SAFE = new Set([
  'int32_constant', 'float64_constant', 'bit_constant', 'tagged_constant', 'oddball_constant', 'string_constant',
  'int32_to_tagged', 'float64_to_tagged', 'bit_to_tagged', 'int32_to_float64', 'uint32_to_float64', 'float64_to_int32', 'int32_to_bit', 'float64_to_bit', 'bit_not', 'number_to_float64',
  'int32_add', 'int32_sub', 'int32_mul', 'int32_and', 'int32_or', 'int32_xor', 'int32_shl', 'int32_sar', 'int32_shr_logical', 'int32_neg',
  'int32_eq', 'int32_lt', 'int32_le', 'int32_gt', 'int32_ge', 'float64_add', 'float64_sub', 'float64_mul', 'float64_div', 'float64_neg', 'float64_mod',
  'float64_eq', 'float64_lt', 'float64_le', 'float64_gt', 'float64_ge', 'check_internalized_string', 'string_identity', 'closure_is', 'load_context_slot',
  'checked_int32_add', 'checked_int32_sub', 'checked_int32_mul', 'checked_int32_div', 'checked_int32_mod', 'checked_int32_neg', 'checked_int32_shr_logical',
  'bailout_state', 'untag_int32', 'untag_float64', 'untag_bit', 'checked_float64_to_int32', 'addition_guard', 'empty_object', 'new_receiver', 'jump', 'br',
]);
/** keys a named access never has as a plain own property of a new object */
const SPECIAL_KEY = (k: string): boolean => k === '__proto__' || /^(0|[1-9]\d*)$/.test(k);

const edgesOf = (t: V | null | undefined): { block: Block; args: V[] }[] => (t?.edges ?? []) as { block: Block; args: V[] }[];

/** Make the function's new objects virtual where they do not escape (see the file's header). */
export function virtualObjects(f: AnyFn, stats: VirtualStats): void {
  const rpo = tk.std.depthFirst(f).rpo as Block[];
  const hot = new Set(rpo);
  const candidates = rpo.flatMap(blk => (blk.values() as V[]).filter(v => v.kind === 'empty_object' || v.kind === 'new_receiver'));
  if (!candidates.length) return;
  const dom = tk.std.dominators(f);
  // the resume blocks, by name, and the bailout state of each
  const stateOf = new Map<Block, V>();
  for (const blk of rpo) for (const s of (blk.values() as V[]).filter(v => v.kind === 'bailout_state')) stateOf.set(f.block(s.attrs.to as string) as Block, s);
  for (const o of candidates) {
    stats.candidates++;
    const why = virtualize(f, o, hot, rpo, dom, stateOf);
    if (why) stats.real.set(why, (stats.real.get(why) ?? 0) + 1);
    if (!why) stats.virtual++;
  }
}

/** o's addition guard: after it, past the guard's bailout state (whole.ts speculativeObject) */
const guardOf = (o: V): V | null => {
  const vs = (o.block as Block).values() as V[];
  let i = vs.indexOf(o) + 1;
  while (vs[i]?.kind === 'bailout_state' || vs[i]?.kind === 'oddball_constant') i++;
  const g = vs[i];
  return g && g.kind === 'addition_guard' ? g : null;
};

type Shape = string[] | 'conflict';

function virtualize(f: AnyFn, o: V, hot: Set<Block>, rpo: Block[], dom: { dominates(a: Block, b: Block): boolean }, stateOf: Map<Block, V>): string | null {
  const home = o.block as Block;
  const guard = guardOf(o);
  if (!guard) return 'no addition guard';
  // ---- uses
  const generic: V[] = [];
  for (const u of o.uses as V[]) {
    if (!hot.has(u.block as Block)) {
      generic.push(u);
      continue;
    }
    if (u.kind === 'named_store' && u.args[0] === o && u.args[1] !== o && !SPECIAL_KEY(u.attrs.key as string)) continue;
    if (u.kind === 'named_load' && u.args[0] === o && !SPECIAL_KEY(u.attrs.key as string)) continue;
    if (u.kind === 'bailout_state') continue;
    return `escapes: ${u.kind}`;
  }
  // ---- the shape at each point: the blocks o's block dominates, in reverse postorder (o's block from o on)
  const region = rpo.filter(blk => dom.dominates(home, blk));
  const inOf = new Map<Block, Shape>();
  const outOf = new Map<Block, Shape>();
  const meet = (a: Shape | undefined, b: Shape): Shape => (a === undefined ? b : a === 'conflict' || b === 'conflict' || a.join() !== b.join() ? 'conflict' : a);
  const from = (blk: Block): V[] => {
    const vs = blk.values() as V[];
    return blk === home ? vs.slice(vs.indexOf(o) + 1) : vs;
  };
  /** the shape after each op of a block, given the shape into it */
  const walk = (blk: Block, shape: Shape, visit?: (v: V, before: Shape) => void): Shape => {
    let s = shape;
    for (const v of from(blk)) {
      visit?.(v, s);
      if (s !== 'conflict' && v.kind === 'named_store' && v.args[0] === o && !s.includes(v.attrs.key as string)) s = [...s, v.attrs.key as string];
    }
    return s;
  };
  for (let changed = true; changed; ) {
    changed = false;
    for (const blk of region) {
      let s: Shape | undefined;
      if (blk === home) s = [];
      else for (const p of blk.preds as Block[]) if (outOf.has(p)) s = meet(s, outOf.get(p)!);
      if (s === undefined) continue;
      inOf.set(blk, s);
      const out = walk(blk, s);
      const old = outOf.get(blk);
      if (old === undefined || (old === 'conflict') !== (out === 'conflict') || (old !== 'conflict' && out !== 'conflict' && old.join() !== out.join())) {
        outOf.set(blk, out);
        changed = true;
      }
    }
  }
  // ---- the uses checked against the shape; the additions by assignment
  const assigned: string[] = [];
  let bad: string | null = null;
  const shapeAt = new Map<V, string[]>();
  for (const blk of region) {
    const s0 = inOf.get(blk);
    if (s0 === undefined) continue;
    walk(blk, s0, (v, s) => {
      if (bad || !(o.uses as V[]).includes(v)) return;
      if (s === 'conflict') {
        bad = 'shapes differ where paths join';
        return;
      }
      if (v.kind === 'named_load' && !s.includes(v.attrs.key as string)) bad = `a load of ${v.attrs.key}, which it does not have`;
      if (v.kind === 'named_store' && !s.includes(v.attrs.key as string) && !v.attrs.define) {
        if (!straightAndSafe(o, v)) bad = 'something runs between the allocation and an addition';
        else if (!assigned.includes(v.attrs.key as string)) assigned.push(v.attrs.key as string);
      }
      if (v.kind === 'bailout_state') shapeAt.set(v, s);
    });
  }
  if (bad) return bad;
  for (const u of o.uses as V[]) if (hot.has(u.block as Block) && u.kind !== 'bailout_state' && !inOf.has(u.block as Block)) return 'a use not dominated';
  // ---- materialization points: bailout states holding o, and those whose resume blocks reach a generic use of o
  const genericBlocks = new Set(generic.map(u => u.block as Block));
  const entries = new Set<Block>();
  if (genericBlocks.size) {
    const seen = new Set<Block>();
    const stack = [...genericBlocks];
    while (stack.length) {
      const blk = stack.pop()!;
      if (seen.has(blk)) continue;
      seen.add(blk);
      const preds = blk.preds as Block[];
      if (stateOf.has(blk)) entries.add(blk);
      else if (!preds.length) return 'a generic use not reached through a bailout';
      for (const p of preds) {
        if (hot.has(p)) return 'a generic use reached from the speculative region';
        stack.push(p);
      }
    }
  }
  const states = new Set<V>([...(o.uses as V[]).filter(u => u.kind === 'bailout_state' && hot.has(u.block as Block)), ...[...entries].map(r => stateOf.get(r)!)]);
  for (const s of states) {
    if (!shapeAt.has(s)) {
      // a state reached only for its generic region: it must still be in o's region, after o
      const s0 = inOf.get(s.block as Block);
      if (s0 === undefined) return 'a bailout before the allocation reaches a use';
      let at: Shape | null = null;
      walk(s.block as Block, s0, (v, sh) => {
        if (v === s) at = sh;
      });
      if (at === null || at === 'conflict') return 'a bailout before the allocation reaches a use';
      shapeAt.set(s, at);
    }
  }
  // ---- the rewrite: each key's value, an SSA value over the region
  const lastStore = new Map<Block, Map<string, V>>();
  for (const blk of region) {
    const m = new Map<string, V>();
    for (const v of from(blk)) if (v.kind === 'named_store' && v.args[0] === o) m.set(v.attrs.key as string, v.args[1] as V);
    lastStore.set(blk, m);
  }
  const undef = (): V => {
    const b = f.builder(guard) as B;
    return b.oddball_constant({ which: 'undefined' });
  };
  const ssa = fieldSsa(f, home, region, lastStore, undef);
  // the hot uses, block by block
  const fieldsAt = new Map<V, V[]>();
  for (const blk of region) {
    if (!inOf.has(blk)) continue;
    const cur = new Map<string, V>();
    const read = (k: string): V => cur.get(k) ?? (blk === home ? undef() : ssa.start(blk, k));
    for (const v of from(blk)) {
      if (v.kind === 'named_store' && v.args[0] === o) cur.set(v.attrs.key as string, v.args[1] as V);
      else if (v.kind === 'named_load' && v.args[0] === o) {
        v.replaceUses(read(v.attrs.key as string));
        v.erase();
      } else if (v.kind === 'bailout_state' && states.has(v)) fieldsAt.set(v, shapeAt.get(v)!.map(read));
    }
  }
  for (const blk of region) for (const v of from(blk)) if (v.kind === 'named_store' && v.args[0] === o) v.erase();
  // ---- materialization in each resume block
  const callee = o.kind === 'new_receiver' ? (o.args as V[])[0]! : null;
  const made = new Map<Block, V>();
  for (const s of states) {
    const fields = fieldsAt.get(s) ?? [];
    const shape = shapeAt.get(s)!;
    const R = f.block(s.attrs.to as string) as Block;
    const b0 = f.builder(s) as B;
    const placeholder = b0.oddball_constant({ which: 'undefined' });
    const extra = [...fields, ...(callee ? [callee] : [])];
    const ns = b0.bailout_state(...(s.args as V[]).map(x => (x === o ? placeholder : x)), ...extra, { ...s.attrs });
    const held = (s.args as V[]).map((x, i) => (x === o ? i : -1)).filter(i => i >= 0);
    s.replaceUses(ns);
    s.erase();
    stateOf.set(R, ns);
    const ps = (f.builder(R) as B).params(R, extra.length) as V[];
    ps.forEach(p => ARG_REP.set(p, 'tagged'));
    const first = (R.values() as V[]).find(v => v.kind !== 'arg')!;
    const b = f.builder(first) as B;
    const real = callee ? b.new_receiver(ps[ps.length - 1]) : b.empty_object();
    shape.forEach((k, i) => b.runtime_call(real, b.string_constant({ value: k }), ps[i], { builtin: 'JSDefineOwn' }));
    for (const i of held) R.params[i]!.replaceUses(real);
    made.set(R, real);
  }
  // ---- the generic uses: the object each resume block made, threaded through the generic blocks
  if (generic.length) {
    const reach = genericSsa(f, made);
    for (const u of generic) (u.args as V[]).forEach((x, i) => x === o && u.setArg(i, reach(u.block as Block)));
  }
  // ---- the guard, and the allocation
  if (assigned.length) guard.setAttr('keys', assigned.join(','));
  else {
    const s = (guard.args as V[])[guard.args.length - 1]!;
    guard.erase();
    if (!s.uses.length) s.erase();
  }
  if ((o.uses as V[]).length) throw new Error(`virtual: ${o.ref} still has uses: ${(o.uses as V[]).map(u => u.kind).join(', ')}`);
  o.erase();
  return null;
}

/** whether the path from o to the addition v is straight (each block after o's of one predecessor) and has SAFE ops only
 * (and accesses of o itself) */
function straightAndSafe(o: V, v: V): boolean {
  let blk = v.block as Block;
  let vs = blk.values() as V[];
  let i = vs.indexOf(v) - 1;
  for (;;) {
    for (; i >= 0; i--) {
      const x = vs[i]!;
      if (x === o) return true;
      if ((x.kind === 'named_store' || x.kind === 'named_load') && x.args[0] === o) continue;
      if (x.kind === 'runtime_call' && x.attrs.builtin === 'FunctionContext') continue;
      if (!SAFE.has(x.kind)) return false;
    }
    const preds = blk.preds as Block[];
    if (preds.length !== 1) return false;
    blk = preds[0]!;
    vs = blk.values() as V[];
    i = vs.length - 1;
  }
}

/** the value of each key into a block of the region (Braun et al.'s reads, on a finished function: every block sealed).
 * A block of several predecessors gets a parameter when they bring different values; a cycle through a loop resolves
 * to the one value from outside it */
function fieldSsa(f: AnyFn, home: Block, region: Block[], lastStore: Map<Block, Map<string, V>>, undef: () => V): { start(blk: Block, k: string): V } {
  const inRegion = new Set(region);
  type Slot = { value: V | null; forward: Slot | null };
  const memo = new Map<string, Slot>();
  const resolve = (s: Slot): V => {
    let x: Slot = s;
    while (x.forward) x = x.forward;
    return x.value!;
  };
  const end = (blk: Block, k: string): Slot => {
    const st = lastStore.get(blk)?.get(k);
    if (st) return { value: st, forward: null };
    return startSlot(blk, k);
  };
  const startSlot = (blk: Block, k: string): Slot => {
    const id = `${blk.name}\0${k}`;
    const known = memo.get(id);
    if (known) return known;
    if (blk === home || !inRegion.has(blk)) {
      const s = { value: undef(), forward: null };
      memo.set(id, s);
      return s;
    }
    const preds = (blk.preds as Block[]).filter(p => inRegion.has(p));
    const slot: Slot = { value: null, forward: null };
    memo.set(id, slot);
    if (preds.length === 1) {
      const s = end(preds[0]!, k);
      slot.forward = s;
      return slot;
    }
    // the values the predecessors bring; null: this block's own value (a cycle back to it through a loop)
    const others = [...new Set(preds.map(p => resolveOrNull(end(p, k))).filter(x => x !== null))] as V[];
    if (others.length <= 1) {
      slot.value = others[0] ?? undef();
      return slot;
    }
    // a parameter: each edge from a predecessor passes its value
    const [p] = (f.builder(blk) as B).params(blk, 1) as V[];
    ARG_REP.set(p!, 'tagged');
    slot.value = p!;
    for (const pred of blk.preds as Block[]) {
      const t = pred.terminator as V;
      edgesOf(t).forEach((e, j) => {
        if (e.block !== blk) return;
        const v = inRegion.has(pred) ? resolve(end(pred, k)) : undef();
        t.setEdge(j, blk.to(...e.args, v));
      });
    }
    return slot;
  };
  // a slot still being computed (a cycle) has no value yet: it stands for the block's own value
  const resolveOrNull = (s: Slot): V | null => {
    let x: Slot = s;
    while (x.forward) x = x.forward;
    return x.value;
  };
  return { start: (blk, k) => resolve(startSlot(blk, k)) };
}

/** the object made by the resume blocks (`made`), into each block of the generic region they reach: a parameter where
 * several of them meet */
function genericSsa(f: AnyFn, made: Map<Block, V>): (blk: Block) => V {
  const memo = new Map<Block, V>();
  const pending = new Set<Block>();
  const at = (blk: Block): V => {
    const known = made.get(blk) ?? memo.get(blk);
    if (known) return known;
    const preds = blk.preds as Block[];
    if (preds.length === 1 && !pending.has(blk)) {
      pending.add(blk);
      const v = at(preds[0]!);
      pending.delete(blk);
      memo.set(blk, v);
      return v;
    }
    const [p] = (f.builder(blk) as B).params(blk, 1) as V[];
    ARG_REP.set(p!, 'tagged');
    memo.set(blk, p!);
    for (const pred of preds) {
      const t = pred.terminator as V;
      edgesOf(t).forEach((e, j) => {
        if (e.block === blk) t.setEdge(j, blk.to(...e.args, at(pred)));
      });
    }
    return p!;
  };
  return at;
}

/** Make the new objects of every function's speculative region virtual where they do not escape; the addition guards
 * of the others go, with the bailout states only they used. */
export function virtualizeAll(tjs: ModuleOf<TjsIR>): VirtualStats {
  const stats: VirtualStats = { candidates: 0, virtual: 0, real: new Map() };
  for (const f of tjs.fns as AnyFn[]) {
    virtualObjects(f, stats);
    for (const g of (f.values() as V[]).filter(v => v.kind === 'addition_guard' && !v.attrs.keys)) {
      const s = (g.args as V[])[g.args.length - 1]!;
      g.erase();
      if (!s.uses.length) s.erase();
    }
    simplify(f);
    removeUnreached(f);
  }
  return stats;
}
