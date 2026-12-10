// narrow.ts — what a profile lets tjs speculate about numbers (CTK-JS-014; CTK-JS-012 design-doc/01 §5.2, §5.9): for an
// ign value whose static type (numbers.ts) is `number` or `any`, a narrower type when its training run saw only Smis
// (int32) or only numbers (number). numberTypes takes it as `narrow` and records each narrowed value, which whole.ts then
// guards where it is defined.
//
//   an op with result feedback   its result kinds: only smi → int32; only smi and heapnumber → number (from `any` only)
//   a declared parameter         the operand kinds of its uses that have operand feedback (binary, unary and compare
//                                slots; through the block parameters it is passed to), when there is at least one such
//                                use that ran: the same rule
//   anything else                not narrowed (block parameters join their incoming values)
//   a site that bailed out       not narrowed: the profile's `bailouts` (S7, counted by a compiled run) name the guard's
//                                site, the function key and the op's bytecode offset (`entry` for the parameters)
//
// Only the functions worth it are narrowed: hot ones (invocations and back edges at least HOT), without an exception
// handler (a guard splits a block, and the part before it would lose the handler edge; design-doc §5.9).

import type { AnyValue, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { declaredParams } from './ir.ts';
import type { IgnIR } from './ir.ts';
import type { NumType } from './numbers.ts';
import { feedbackOf } from './profile.ts';
import type { FunctionProfile, Kind, ProfileMatch } from './profile.ts';

type V = AnyValue;

/** the hotness (invocations and back edges of the training run) from which a function is speculated */
export const HOT = 10;

export interface Narrowing {
  /** a narrower type for v than t, or t */
  narrow(v: V, t: NumType): NumType;
  /** the functions it may narrow values of */
  functions: Set<string>;
  /** the one function of the program a call of one of them always called, by its apps/js name (S4's call-target
   * guard: any closure of it) */
  callTarget(call: V): string | null;
}

const only = (ks: readonly Kind[], allowed: readonly Kind[]): boolean => ks.length > 0 && ks.every(k => allowed.includes(k));
/** the type kinds give, when narrower than t */
const fromKinds = (ks: readonly Kind[] | undefined, t: NumType): NumType => {
  if (!ks || (t !== 'number' && t !== 'any')) return t;
  if (only(ks, ['smi'])) return 'int32';
  if (t === 'any' && only(ks, ['smi', 'heapnumber'])) return 'number';
  return t;
};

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
    if (v.kind === 'param') {
      if (!params.has(v)) return t;
      return fromKinds(useKinds(fp, v), t);
    }
    const s = feedbackOf(fp, v);
    if (!s || s.count === 0 || s.kind === 'compare' || s.kind === 'test') return t;
    return fromKinds(s.results, t);
  };
  const byKey = new Map(module.fns.map(f => [f.meta.key as string, f.name]));
  const callTarget = (c: V): string | null => {
    const fp = profiles.get(c.fn?.name);
    const s = fp && feedbackOf(fp, c);
    if (!s || failed.has(siteOf(c)) || s.kind !== 'call' || s.megamorphic || s.count === 0 || s.targets?.length !== 1) return null;
    const t = s.targets[0]!;
    return t.fn && t.count === s.count ? (byKey.get(t.fn) ?? null) : null;
  };
  return { narrow, functions, callTarget };
}
