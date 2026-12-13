// retype.ts — retyping after inlining (CTK-JS-018 design-doc/01 §8, R5): local rules over a function's tjs once its hot
// calls are inlined. numbers.ts types each function alone, so an inlined callee keeps its own representations: `sumX(o)
// { return o.x + o.y; }` adds doubles (an int32 does not pay inside it), and a caller that wants an int32 boxes the
// double and untags it again. The rules see the copy and its caller together:
//
//   0  carry a provably integral loop index as int32 across the back edge (see integerIndices)
//   1  untag_int32(float64_to_tagged x, s)            → checked_float64_to_int32(x, s)
//   2  checked_float64_to_int32(float64_add|sub(int32_to_float64 a, int32_to_float64 b), s)
//                                                      → checked_int32_add|sub(a, b, s) {overflow}
//      the sum of two int32s is exact in a double and never −0: it is an int32 exactly when the int32 operation does
//      not overflow, and then the guard bails out with the same state
//   3  float64_to_int32(float64_add|sub(int32_to_float64 a, int32_to_float64 b)) → int32_add|sub(a, b)
//      ToInt32 of the exact sum is the wrapping one. Not mul: a double product of two int32s is not exact past 2^53
//   4  float64_to_tagged(int32_to_float64 a)           → int32_to_tagged a
//   5  a value only bailout states use, made by a pure op (a box, double arithmetic, a conversion), leaves the states:
//      each state passes its operands instead (a constant operand is made again), and its resume block computes it
//      first. A box the speculative code no longer needs is then made only when a guard fails
//
// A rule replaces only the value it matches: an operand with other uses stays for them. The rules run until none
// fires, then simplify() (inline.ts) folds the conversions they leave and removes what is no longer used. Where R2's
// load elimination (maps.ts) runs, retype runs after it: a field R2 forwards from an int32 store is an
// int32_to_float64 that rules 2 and 3 can use.

import type { AnyBuilder, AnyValue, Block as TkBlock, Fn, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { COLD } from '@go-go-golems/ctk-mid';
import { simplify } from './inline.ts';
import { isInt32Constant } from './numbers.ts';
import { ARG_REP } from './tjs.ts';
import type { Rep, TjsIR } from './tjs.ts';

type V = AnyValue;
type Block = TkBlock<any>;
type AnyFn = Fn<any>;
type B = AnyBuilder & Record<string, any>;

/** how often each rule fired, over the functions retyped */
export interface RetypeStats {
  /** rule 1: an untag of a boxed double */
  untagBox: number;
  /** rule 2: a checked conversion of an int32 sum or difference */
  checkedAdd: number;
  /** rule 3: a truncation of an int32 sum or difference */
  wrappingAdd: number;
  /** rule 4: a box of an int32 made as a double */
  int32Box: number;
  /** rule 5: values moved from bailout states into resume blocks */
  sunk: number;
}

const INT32_OF = { float64_add: ['checked_int32_add', 'int32_add'], float64_sub: ['checked_int32_sub', 'int32_sub'] } as const;
/** the pure ops rule 5 moves into a resume block */
const SINKABLE = new Set(['float64_to_tagged', 'int32_to_tagged', 'bit_to_tagged', 'int32_to_float64', 'uint32_to_float64', 'float64_to_int32', 'float64_add', 'float64_sub', 'float64_mul', 'float64_div', 'float64_neg']);
/** operands made again in the resume block rather than passed */
const CONSTANTS = new Set(['int32_constant', 'float64_constant', 'bit_constant', 'tagged_constant', 'oddball_constant', 'string_constant']);

/** Retype every function of a program's tjs (see the file's header). */
export function retypeAll(tjs: ModuleOf<TjsIR>): RetypeStats {
  const stats: RetypeStats = { untagBox: 0, checkedAdd: 0, wrappingAdd: 0, int32Box: 0, sunk: 0 };
  for (const f of tjs.fns as AnyFn[]) retype(f, stats);
  return stats;
}

export function retype(f: AnyFn, stats: RetypeStats): void {
  let fired = integerIndices(f, stats);
  for (let changed = true; changed; ) {
    changed = false;
    for (const v of f.values() as V[]) {
      const r = rewrite(v, stats);
      if (r) {
        v.replaceWith(r);
        changed = fired = true;
      }
    }
  }
  if (fired) simplify(f);
  if (sinkStates(f, stats)) simplify(f);
}

/** Rule 0. A checked increment widened back to a double to meet the entry value at a loop header.
 * After inlining or an exit to generic code, the entry may itself be a widened int32 forwarded through
 * a block parameter. Inspect every edge (two arms can have the same destination), never an implicit
 * resume entry. No new assumption on the loop limit, no change to the point of the overflow check. */
function integerIndices(f: AnyFn, stats: RetypeStats): boolean {
  if (f.meta.osr) return false;
  let resumes: Map<Block, V[]> | undefined;
  const inputs = (arg: V) => {
    const block = arg.block as Block;
    const incoming: { term: V; edge: number; args: V[]; index: number }[] = [];
    if (block === f.entry || COLD.has(block) || (resumes ??= statesOf(f)).has(block)) return incoming;
    const index = (block.params as V[]).indexOf(arg);
    for (const pred of block.preds as Block[]) {
      const term = pred.terminator as V;
      (term.edges as { block: Block; args: V[] }[]).forEach((e, edge) => {
        if (e.block === block) incoming.push({ term, edge, args: e.args, index });
      });
    }
    return incoming;
  };
  const integer = (x: V): V | null => {
    const seen = new Set<V>();
    while (x.kind === 'arg' && !seen.has(x)) {
      seen.add(x);
      const edges = inputs(x);
      if (edges.length !== 1) return null;
      x = edges[0].args[edges[0].index];
    }
    return x.kind === 'int32_to_float64' ? x.arg(0) : null;
  };
  let changed = false;
  for (const guard of f.values('checked_float64_to_int32') as V[]) {
    const sum = guard.arg(0);
    if (sum.kind !== 'float64_add' && sum.kind !== 'float64_sub') continue;
    const i = sum.arg(0), step = sum.arg(1);
    if (i.kind !== 'arg' || i.rep !== 'float64' || step.kind !== 'float64_constant' || !isInt32Constant(step.attrs.value as number)) continue;
    const uses = [...i.uses] as V[];
    const keys = uses.filter(u => u.kind === 'float64_to_tagged').flatMap(u =>
      (u.uses as V[]).filter(k => (k.kind === 'keyed_load' || k.kind === 'keyed_store') && k.arg(1) === u));
    if (!keys.length) continue;
    const edges = inputs(i);
    const sources = edges.map(e => integer(e.args[e.index]));
    if (!sources.includes(guard) || sources.includes(null)) continue;

    // Only the parameter and the key change representation. The original double view remains valid
    // for all other uses, including the exact result in the overflow state, which rule 5 can sink.
    const block = i.block as Block;
    ARG_REP.set(i, 'int32');
    edges.forEach(({ term, edge, args, index }, j) => {
      args[index] = sources[j]!;
      term.setEdge(edge, block.to(...args));
    });
    const first = (block.values() as V[]).find(v => v.kind !== 'arg')!;
    const wide = (f.builder(first) as B).int32_to_float64(i);
    for (const u of uses) (u.args as V[]).forEach((x, j) => { if (x === i) u.setArg(j, wide); });
    for (const key of keys) key.setArg(1, i);
    const op = INT32_OF[sum.kind as keyof typeof INT32_OF][0];
    guard.replaceWith((b: B) => b[op](i, b.int32_constant({ value: step.attrs.value }), guard.arg(1), { checks: 'overflow' }));
    stats.checkedAdd++;
    changed = true;
  }
  return changed;
}

/** rules 1 to 4: what replaces v (a function of a builder placed before it), or null */
function rewrite(v: V, stats: RetypeStats): ((b: B) => V) | null {
  const x = (v.args as V[])[0];
  if (!x) return null;
  const s = (v.args as V[])[1];
  if (v.kind === 'untag_int32' && x.kind === 'float64_to_tagged') {
    stats.untagBox++;
    return b => b.checked_float64_to_int32((x.args as V[])[0], s);
  }
  if ((v.kind === 'checked_float64_to_int32' || v.kind === 'float64_to_int32') && (x.kind === 'float64_add' || x.kind === 'float64_sub')) {
    const [p, q] = x.args as V[];
    if (p!.kind !== 'int32_to_float64' || q!.kind !== 'int32_to_float64') return null;
    const [checked, plain] = INT32_OF[x.kind as keyof typeof INT32_OF];
    const a = (p!.args as V[])[0];
    const c = (q!.args as V[])[0];
    if (v.kind === 'checked_float64_to_int32') {
      stats.checkedAdd++;
      return b => b[checked](a, c, s, { checks: 'overflow' });
    }
    stats.wrappingAdd++;
    return b => b[plain](a, c);
  }
  if (v.kind === 'float64_to_tagged' && x.kind === 'int32_to_float64') {
    stats.int32Box++;
    return b => b.int32_to_tagged((x.args as V[])[0]);
  }
  return null;
}

/** the bailout states that name each resume block */
function statesOf(f: AnyFn): Map<Block, V[]> {
  const by = new Map<Block, V[]>();
  for (const s of f.values('bailout_state') as V[]) {
    const to = f.block(s.attrs.to as string) as Block;
    by.set(to, [...(by.get(to) ?? []), s]);
  }
  return by;
}

let blocks = 0;

/** rule 5, until no value moves; whether one did */
function sinkStates(f: AnyFn, stats: RetypeStats): boolean {
  let any = false;
  for (let changed = true; changed; ) {
    changed = false;
    const states = statesOf(f);
    for (const v of f.values() as V[]) {
      if (!SINKABLE.has(v.kind) || !v.uses.length) continue;
      if (!(v.uses as V[]).every(u => u.kind === 'bailout_state')) continue;
      for (const s of new Set(v.uses as V[])) {
        const R = f.block(s.attrs.to as string) as Block;
        // a resume block that one state alone reaches (a copy's generic return also jumps to its caller's)
        if (states.get(R)!.length !== 1 || (R.preds as Block[]).length) continue;
        sinkInto(f, s, R, v);
        stats.sunk++;
        changed = any = true;
      }
      if (changed) break; // the states changed: look again
    }
  }
  return any;
}

/** state s stops passing v: it passes v's operands (those it does not pass yet), and a copy of s's resume block R
 * computes v from them before R's first value */
function sinkInto(f: AnyFn, s: V, R: Block, v: V): void {
  const old = s.args as V[];
  const kept = old.filter(x => x !== v);
  const passed = [...kept, ...(v.args as V[]).filter((x, i, xs) => !CONSTANTS.has(x.kind) && !kept.includes(x) && xs.indexOf(x) === i)];
  const nr = f.addBlock(`${R.name.replace(/(\.s\d+)+$/, '')}.s${++blocks}`, { after: R }) as Block;
  if (COLD.has(R)) COLD.set(nr, true);
  const b = f.builder(nr) as B;
  const ps = b.params(nr, passed.length) as V[];
  const oldParams = R.params as V[];
  const repOf = (x: V): Rep => {
    const i = old.indexOf(x);
    return (i >= 0 ? ARG_REP.get(oldParams[i]!) : x.rep) as Rep;
  };
  passed.forEach((x, i) => ARG_REP.set(ps[i]!, repOf(x)));
  const param = (x: V): V => ps[passed.indexOf(x)]!;
  b.loc(v.loc?.where ?? null, v.loc?.text);
  const operand = (x: V): V => (CONSTANTS.has(x.kind) ? b[x.kind](x.attrs) : param(x));
  const operands = (v.args as V[]).map(operand);
  const made: V = Object.keys(v.attrs).length ? b[v.kind](...operands, v.attrs) : b[v.kind](...operands);
  for (const x of [...(R.values() as V[])]) if (x.kind !== 'arg') x.moveTo(nr);
  oldParams.forEach((p, i) => p.replaceUses(old[i] === v ? made : param(old[i]!)));
  s.replaceWith((sb: B) => sb.bailout_state(...passed, { ...s.attrs, to: nr.name }));
  f.removeBlocks([R]);
  // v is pure: with no use left, it goes now, so that its operands may move next
  if (!v.uses.length) v.erase();
}
