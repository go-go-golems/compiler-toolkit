// flow.ts — where control goes and what it carries, the same for the toolkit's two styles of blocks: `tk.frag.cfg`
// with phis, and `tk.frag.edges` with block parameters. The checker, the ranges and the lowering all walk functions
// through this file.

import type { AnyValue, Block, Fn } from '@go-go-golems/compiler-toolkit';
import { meaningOf, takesAt } from './means.ts';
import type { ValType } from './words.ts';

type B = Block<any>;

/** when an edge is taken: on a value that is not zero (`yes`) or zero, on a switch's case, or on none of its cases */
export type When =
  | { on: AnyValue; yes: boolean }
  | { on: AnyValue; is: number | bigint }
  | { on: AnyValue; not: (number | bigint)[] };
/** an edge out of a block: where it goes, when (always, without `when`), and the value each phi or parameter there gets */
export interface Way {
  from: B;
  to: B;
  when?: When;
  gives: [AnyValue, AnyValue][];
}
/** how a block ends */
export type End = { ways: Way[] } | { ret: AnyValue[] } | { trap: string } | { unknown: string };

/** the phis or parameters a block starts with */
export const entering = (b: B): AnyValue[] => [...b.params, ...b.phis] as AnyValue[];
/** the values of a block that compute: without its phis, its parameters and its terminator */
export const computing = (b: B): AnyValue[] =>
  (b.values() as AnyValue[]).filter(v => v.kind !== 'phi' && v.kind !== 'arg' && !v.op.terminator);

export function endOf(b: B): End {
  const t = b.terminator as AnyValue | null;
  if (!t) return { unknown: `block ${b.name} has no terminator` };
  const edges: { block: B; args: AnyValue[] }[] | undefined = t.edgeArgc ? t.edges : undefined;
  const way = (k: number, when?: When): Way => {
    const to = t.targets![k] as B;
    const gives = entering(to).map((p, i): [AnyValue, AnyValue] => [
      p,
      p.kind === 'phi' ? p.args[p.incomingBlocks!.indexOf(b)] : edges![k].args[i],
    ]);
    return { from: b, to, when, gives };
  };
  const two = (on: AnyValue): End => ({ ways: [way(0, { on, yes: true }), way(1, { on, yes: false })] });
  switch (t.kind) {
    case 'jump':
      return { ways: [way(0)] };
    case 'br': // of cfg: a jump; of edges: a branch
      return edges ? two(t.args[0]) : { ways: [way(0)] };
    case 'cbr':
      return two(t.args[0]);
    case 'switch': {
      const cases = t.attrs.cases as (number | bigint)[], on = t.args[0];
      return { ways: [...cases.map((is, k) => way(k, { on, is })), way(cases.length, { on, not: cases })] };
    }
    case 'ret':
      return { ret: [...t.args] as AnyValue[] };
    case 'trap':
    case 'unreachable':
      return { trap: t.kind };
  }
  return { unknown: `the terminator ${t.kind} has no meaning here` };
}

const NAMED: Record<string, ValType> = { i32: 'i32', i64: 'i64', f32: 'f32', f64: 'f64', ptr: 'i32' };
interface Typed { takes?: ValType[]; gives?: ValType; type?: unknown }

/** the type a value has by itself: what Mid's `v.type` says, else what its op gives; undefined when neither says */
function ownType(v: AnyValue): ValType | undefined {
  const spec = v.op.spec as Typed;
  if (spec.type !== undefined) {
    try {
      return NAMED[String(v.type)];
    } catch {
      return undefined; // Mid's param without `fn.meta.params`
    }
  }
  return (v.op.terminator ? undefined : meaningOf(v.op))?.gives ?? spec.gives;
}

/**
 * The type of every value of a function: what its op gives; for a parameter, a phi or a block parameter, what the ops
 * that use it take, or what is passed to it. A value nothing says anything about is an i32.
 */
export function typesOf(fn: Fn<any>): Map<AnyValue, ValType> {
  const types = new Map<AnyValue, ValType>();
  const set = (v: AnyValue, t: ValType | undefined, why: string): boolean => {
    if (!t) return false;
    const old = types.get(v);
    if (old === undefined) types.set(v, t);
    else if (old !== t) throw new TypeError(`${fn.name}: ${v.ref} is an ${old}, and ${why} takes an ${t}`);
    return old === undefined;
  };
  const declared = fn.meta.params as string[] | undefined;
  (fn.params as AnyValue[]).forEach((p, i) => set(p, NAMED[declared?.[i] ?? ''], fn.name));
  const all = fn.values() as AnyValue[];
  for (const v of all) if (v.hasResult) set(v, ownType(v), v.kind);
  for (const v of all) {
    const o = v.op.terminator ? undefined : (meaningOf(v.op) ?? (v.op.spec as Typed));
    if (o?.takes) v.args.forEach((a: AnyValue, k: number) => set(a, takesAt(o as { takes: ValType[] }, k), v.kind));
  }
  // what is passed along edges, both ways, until nothing is learnt
  for (let again = true; again; ) {
    again = false;
    for (const b of fn.blocks as B[]) {
      const end = endOf(b);
      if ('ways' in end)
        for (const w of end.ways)
          for (const [to, from] of w.gives) {
            if (from && set(to, types.get(from), to.kind)) again = true;
            if (from && set(from, types.get(to), to.kind)) again = true;
          }
    }
  }
  for (const v of [...(fn.params as AnyValue[]), ...all]) if (!types.has(v)) types.set(v, 'i32');
  return types;
}
