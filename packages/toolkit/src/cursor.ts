// Create a cursor from the IR prototype without depending on concrete value or builder classes.
import type { IR } from './ir.ts';
import type { Value } from './value.ts';
import type { Block, Fn } from './function.ts';
import type { BuilderOf, Shape } from './types.ts';
import { checks, didYouMean, memberNames, PROBES } from './diag.ts';

/** a source position (b.loc) */
export interface Loc {
  where: string;
  text: string;
}

/** where a builder puts what it makes, and what it records */
export interface Place {
  block?: Block<any> | null;
  before?: Value<any> | null;
  origin?: unknown[];
  by?: string | null;
  loc?: Loc | null;
  id?: number;
  targets?: Block<any>[];
  edgeArgc?: number[];
  /** a parameter's type, if it is known from the start (later: v.typed) */
  type?: unknown;
}

/** A builder: its methods are the IR's op names (opsProto); with checks on, it is a proxy that turns any other name into
 * an error listing the ops. */
export function makeBuilder<S extends Shape>(
  ir: IR<S>,
  fn: Fn<S>,
  block: Block<S> | null,
  o: { before?: Value<any> | null; origin?: unknown[]; by?: string | null; loc?: Loc | null },
): BuilderOf<S> {
  const raw = Object.create(ir.builderProto);
  Object.assign(raw, {
    ir,
    fn,
    self: null,
    _cur: block,
    _before: o.before ?? null,
    _origin: o.origin ?? [],
    _by: o.by ?? null,
    _loc: o.loc ?? null,
    _id: undefined,
  });
  if (!checks()) {
    raw.self = raw;
    return raw;
  }
  const p = new Proxy(raw, {
    get(t, k, r) {
      if (typeof k === 'symbol' || k in t) return Reflect.get(t, k, r);
      if (PROBES.has(k)) return undefined;
      const names = ir.complete().map(op => op.name);
      throw new TypeError(
        `${ir.name} has no op '${k}'${didYouMean(k, [...names, ...memberNames(t)])} (ops: ${names.join(', ')})`,
      );
    },
  });
  raw.self = p;
  return p;
}
