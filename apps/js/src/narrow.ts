// narrow.ts — what a profile lets tjs speculate about numbers (CTK-JS-014; CTK-JS-012 design-doc/01 §5.2, §5.9): for an
// ign value whose static type (numbers.ts) is `number` or `any`, a narrower type when its training run saw only Smis
// (int32) or only numbers (number). numberTypes takes it as `narrow` and records each narrowed value, which whole/build.ts then
// guards where it is defined.
//
//   an op with result feedback   its result kinds: only smi → int32 where an int32 pays (int32Pays: it reaches a
//                                bitwise op, a remainder or a keyed access), else number from `any`; only smi and
//                                heapnumber → number (from `any` only)
//   a declared parameter, or a   the operand kinds of its uses that have operand feedback (binary, unary and compare
//   context slot's value
//   (no feedback of its own)     slots; through the block parameters it is passed to), when there is at least one such
//                                use that ran: the same rule
//   anything else                not narrowed (block parameters join their incoming values)
//   a site that bailed out       not narrowed: the profile's `bailouts` (S7, counted by a compiled run) name the guard's
//                                site, the function key and the op's bytecode offset (`entry` for the parameters)
//   a call                       its targets (CTK-JS-017 D3): up to MAX_TARGETS functions of the program, the most
//                                frequent first, when the site is not megamorphic and every call it saw went to one of
//                                them
//
// Only the functions worth it are narrowed: hot ones (invocations and back edges at least HOT), without an exception
// handler (a guard splits a block, and the part before it would lose the handler edge; design-doc §5.9).

import type { AnyValue, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { declaredParams } from './ir.ts';
import type { IgnIR } from './ir.ts';
import type { NumType } from './numbers.ts';
import { feedbackOf } from './feedback.ts';
import type { ProfileMatch } from './feedback.ts';
import type { FunctionProfile, Kind } from './profile.ts';

type V = AnyValue;

/** the hotness (invocations and back edges of the training run) from which a function is speculated */
export const HOT = 10;
/** the most targets a call dispatches to directly (CTK-JS-017 D3): the inline caches' entries (whole/access-plan.ts MAX_ENTRIES) */
export const MAX_TARGETS = 4;

export interface Narrowing {
  /** a narrower type for v than t, or t */
  narrow(v: V, t: NumType): NumType;
  /** the functions it may narrow values of */
  functions: Set<string>;
  /** the functions of the program a call (or a construction: D6) of one of them called, by their apps/js names, the
   * most frequent first (CTK-JS-017 D3: the call compares its callee with each, any closure of it, and calls the one it
   * is directly); null when the call went elsewhere too, or to more than MAX_TARGETS */
  callTargets(call: V): string[] | null;
  /** whether a call of one of them ran at least HOT times in training (CTK-JS-017 D4: its direct calls are inlined) */
  hotCall(call: V): boolean;
}

const only = (ks: readonly Kind[], allowed: readonly Kind[]): boolean => ks.length > 0 && ks.every(k => allowed.includes(k));
/** the type kinds give, when narrower than t: Smis only an int32 where an int32 pays (`int32Pays`), else a double */
const fromKinds = (ks: readonly Kind[] | undefined, t: NumType, v: V): NumType => {
  if (!ks || (t !== 'number' && t !== 'any')) return t;
  if (only(ks, ['smi']) && int32Pays(v)) return 'int32';
  if (t === 'any' && only(ks, ['smi', 'heapnumber'])) return 'number';
  if (t === 'any' && only(ks, ['smi'])) return 'number';
  return t;
};

/** the ops an int32 operand makes cheaper than a double: the bitwise ones (no ToInt32), the remainder (an integer
 * division, not fmod), a keyed access's key */
const INT32_USES = new Set(['bitand', 'bitor', 'bitxor', 'shl', 'sar', 'shr', 'bitnot', 'mod', 'get_keyed', 'set_keyed']);
/** the ops through which an int32 stays one (the speculated arithmetic, a block parameter) */
const INT32_CARRIERS = new Set(['add', 'sub', 'mul', 'inc', 'dec', 'neg', 'to_number', 'to_numeric']);

/** Whether narrowing v to an int32 pays (CTK-JS-012 design-doc/01 §5.9): an unboxed double already computes without
 * calls, so an int32 is worth its guard only where v is a remainder, or reaches, through arithmetic and block
 * parameters, an op that is cheaper on int32s. A double that only meets calls, comparisons and other doubles stays one (fib: n - 1, a call's
 * argument, compared, added). */
const pays = new WeakMap<object, boolean>();
function int32Pays(v: V): boolean {
  const known = pays.get(v);
  if (known !== undefined) return known;
  // a remainder is itself cheaper on int32s (an integer division, not fmod), unless an operand is a call's result: a
  // call keeps its callee's result type, so the remainder would be fmod and a guard after it (squares' square(k) % 1000)
  if (v.kind === 'mod' && !(v.args as V[]).some(a => a.kind === 'call')) return true;
  const seen = new Set<V>();
  const reaches = (x: V, depth: number): boolean => {
    if (seen.has(x) || depth > 8) return false;
    seen.add(x);
    for (const u of x.uses as V[]) {
      if (INT32_USES.has(u.kind)) return true;
      if (INT32_CARRIERS.has(u.kind) && reaches(u, depth + 1)) return true;
      for (const e of (u.edges ?? []) as { block: { params: V[] }; args: V[] }[])
        for (let j = 0; j < e.args.length; j++) if (e.args[j] === x && reaches(e.block.params[j], depth + 1)) return true;
    }
    return false;
  };
  const r = reaches(v, 0);
  pays.set(v, r);
  return r;
}

const OPERAND_SLOTS = new Set(['binary', 'unary', 'compare']);

/** the operand kinds the uses of v saw, following it through the block parameters it is passed to (a parameter that
 * enters a loop is used by the loop's phi); undefined when no use with operand feedback ran */
function useKinds(fp: FunctionProfile, v: V): Kind[] | undefined {
  const seen = new Set<Kind>();
  const visited = new Set<V>();
  const walk = (x: V): void => {
    if (visited.has(x)) return;
    visited.add(x);
    for (const u of x.uses as V[]) {
      const s = feedbackOf(fp, u);
      if (s && OPERAND_SLOTS.has(s.kind) && s.count > 0 && s.operands) for (const k of s.operands) seen.add(k);
      for (const e of (u.edges ?? []) as { block: { params: V[] }; args: V[] }[]) e.args.forEach((a, j) => a === x && walk(e.block.params[j]));
    }
  };
  walk(v);
  return seen.size ? [...seen] : undefined;
}

/** The narrowing a matched profile gives (`profile` null or a function unprofiled: none). */
export function profileNarrowing(module: ModuleOf<IgnIR>, match: ProfileMatch | null): Narrowing {
  const functions = new Set<string>();
  const profiles = new Map<string, FunctionProfile>();
  for (const f of module.fns) {
    const fp = match?.of.get(f.name);
    if (!fp || fp.invocations + fp.backedges < HOT) continue;
    if ((f.values() as V[]).some(v => v.kind === 'catch_branch')) continue;
    functions.add(f.name);
    profiles.set(f.name, fp);
  }
  // S7: the sites whose guards failed in a compiled run
  const failed = new Set((match?.profile.bailouts ?? []).filter(b => b.count > 0).map(b => b.site));
  const siteOf = (v: V): string => `${v.fn?.meta.key}@${v.kind === 'param' ? 'entry' : (v.loc?.where.split('@').pop() ?? '')}`;
  const params = new Set<V>();
  for (const f of module.fns) if (functions.has(f.name)) for (const p of declaredParams(f)) params.add(p as V);
  const narrow = (v: V, t: NumType): NumType => {
    if (t !== 'number' && t !== 'any') return t;
    const fp = profiles.get(v.fn?.name);
    if (!fp || failed.has(siteOf(v))) return t;
    if (v.kind === 'param' || v.kind === 'ctx_get') {
      if (v.kind === 'param' && !params.has(v)) return t;
      return fromKinds(useKinds(fp, v), t, v);
    }
    const s = feedbackOf(fp, v);
    if (!s || s.count === 0 || s.kind === 'compare' || s.kind === 'test') return t;
    return fromKinds(s.results, t, v);
  };
  const byKey = new Map(module.fns.map(f => [f.meta.key as string, f.name]));
  const callTargets = (c: V): string[] | null => {
    const fp = profiles.get(c.fn?.name);
    const s = fp && feedbackOf(fp, c);
    if (!s || failed.has(siteOf(c)) || (s.kind !== 'call' && s.kind !== 'construct') || s.megamorphic || s.count === 0 || !s.targets?.length || s.targets.length > MAX_TARGETS) return null;
    const names = s.targets.map(t => (t.fn ? byKey.get(t.fn) : undefined));
    if (names.some(n => n === undefined) || s.targets.reduce((n, t) => n + t.count, 0) !== s.count) return null;
    return names as string[];
  };
  const hotCall = (c: V): boolean => {
    const fp = profiles.get(c.fn?.name);
    const s = fp && feedbackOf(fp, c);
    return !!s && (s.kind === 'call' || s.kind === 'construct') && s.count >= HOT;
  };
  return { narrow, functions, callTargets, hotCall };
}

/** The narrowing of a second version (CTK-JS-022 design-doc/01 §4.3): every int32 speculation widened to a number, as
 * V8's feedback goes from SignedSmall to Number after an overflow, at every site at once. A value narrowed from
 * `number` to `int32` (arithmetic) is not narrowed (its double needs no guard); one narrowed from `any` (a field, a
 * call's result) is narrowed to `number`. */
export const widenInt32 = (narrow: Narrowing['narrow']): Narrowing['narrow'] => (v, t) => {
  const n = narrow(v, t);
  return n === 'int32' ? (t === 'any' ? 'number' : t) : n;
};
