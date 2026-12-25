// lower.ts — from one IR to another: a table of lambdas, one per source op. Each lambda gets the source value, a
// builder of the target IR (placed in the matching block) and the source arguments already lowered; what it builds
// records the source value as its origin. Blocks, phis and the cfg terminators carry over when both IRs have them.
// In a lowering with { many: true }, one source value stands for a list of target values: a word for its bits, a wide
// integer for its halves. The cases then take and return lists.

import { Documented } from './docs.ts';
import { TkError, strict, describe } from './diag.ts';
import { copyEntries } from './attributes.ts';
import { IR } from './ir.ts';
import { Module, Fn } from './function.ts';
import { Value } from './value.ts';
import { makeBuilder } from './cursor.ts';
import type { Block } from './function.ts';
import { withBy } from './context.ts';
import { step } from './instrument.ts';
import { depthFirst } from './std/graph.ts';
import type { AnyBuilder, BuilderOf, OpNames, Shape, Val, ValOf } from './types.ts';

/** what a lowering of an op with regions can do: lower a region where it wants, as often as it wants */
export interface Inner {
  /**
   * lower the body of a region at the builder's place, with these values for its parameters; gives what it yields. Each
   * call lowers it anew, so an unrolled loop calls it once per iteration.
   */
  body(region: Block<any>, b: AnyBuilder, params?: unknown[]): any[];
  /** what a source value was lowered to */
  get(v: Value<any>): any;
  /** what a source value counts as from here on (a parameter that a body has not been called with, for example) */
  set(v: Value<any>, x: unknown): void;
}

/**
 * how one source op lowers: the source value, a builder of the target IR, the lowered arguments, the block map. In a
 * lowering to many values (M), each lowered argument is a list, and so is the result.
 */
export type LowerCase<F extends Shape, T extends Shape, K extends PropertyKey, M extends boolean = false> = (
  v: ValOf<F, K>,
  b: BuilderOf<T>,
  args: M extends true ? Val<T>[][] : Val<T>[],
  bmap: Map<Block<F>, Block<T>>,
  inner: Inner,
) => (M extends true ? readonly Value<T>[] : Record<string, unknown>) | Value<T> | void | undefined | null;

const always = (): boolean => true;

export class Lowering<F extends Shape = any, T extends Shape = any, M extends boolean = false> extends Documented {
  declare from: IR<F>;
  declare to: IR<T>;
  declare name: string;
  /** does a source value stand for a list of target values? */
  declare many: boolean;
  declare cases: Map<string, LowerCase<F, T, any, M>>;
  declare private _count: (p: Val<F>) => number;
  constructor(from: IR<F>, to: IR<T>, name?: string, many = false) {
    super();
    if (!(from instanceof IR) || !(to instanceof IR))
      throw new TypeError(`tk.lower(from, to) takes two IRs, got ${describe(from)} and ${describe(to)}`);
    this.from = from;
    this.to = to;
    this.name = name ?? `${from.name}->${to.name}`;
    this.many = many;
    this.cases = new Map();
    this._count = () => 1;
    return strict(this, t => `lowering ${t.name}`);
  }
  /** how one source op, or each of several, lowers: (value, builder, loweredArgs) => target value (or nothing, for an op without result) */
  op<K extends OpNames<F>>(kinds: K | readonly K[], f: LowerCase<F, T, K, M>): this {
    for (const kind of ([] as K[]).concat(kinds as K[])) {
      this.from.ops().get(kind);
      if (typeof f !== 'function')
        throw new TypeError(`${this.name}: .op('${kind}', f) takes (value, builder, args) => value, got ${describe(f)}`);
      this.cases.set(kind, f);
    }
    return this;
  }
  /**
   * ops that both IRs have, such as those of a fragment they share: each lowers to the same op with the same attributes,
   * a terminator with the matching blocks as its targets
   */
  same<K extends OpNames<F> & OpNames<T>>(...kinds: K[]): this {
    for (const kind of kinds) {
      this.from.ops().get(kind);
      const op = this.to.ops().get(kind);
      // without a case of their own, phis carry over with their inputs
      if (kind === 'phi') {
        this.cases.delete(kind);
        continue;
      }
      this.cases.set(kind, ((v: Value<any>, b: any, args: any[], bmap: Map<Block<F>, Block<T>>, inner: Inner) => {
        const one = (a: any, i: number) => {
          if (!Array.isArray(a)) return a;
          if (a.length !== 1)
            throw new TkError(`${this.name}: argument ${i} of ${v.ref} (${kind}) stands for ${a.length} values: '${kind}' needs a case of its own`);
          return a[0];
        };
        const bodies = (v.regions ?? []).map(r => (rb: AnyBuilder, ...params: Value<T>[]) =>
          inner.body(r, rb, params).map(one));
        const copy = b._make(op, [...args.map(one), { ...v.attrs }, ...bodies], {
          targets: v.targets?.map(t => bmap.get(t)!),
          edgeArgc: v.edgeArgc ? [...v.edgeArgc] : undefined,
        });
        v.regions?.forEach((r, i) => copyEntries(r, copy.regions[i]));
        return copy;
      }) as LowerCase<F, T, any, M>);
    }
    return this;
  }
  /** how many parameters a parameter of the source function becomes, in a lowering to many values (default: one) */
  params(count: (p: Val<F>) => number): this {
    if (!this.many) throw new TypeError(`${this.name}: .params(…) is for a lowering made with { many: true }`);
    this._count = count;
    return this;
  }
  applyTo(): never {
    throw new TypeError(`${this.name} makes a new ${this.to.name} module: call .run(module), not apply`);
  }
  /** a new module of the target IR */
  run(mod: Module<F>): Module<T> {
    if (!(mod instanceof Module) || mod.ir !== this.from)
      throw new TypeError(`${this.name}.run(…) takes a ${this.from.name} module, got ${describe(mod)}`);
    const out = this.to.module();
    step(this.name, 'lowering', mod, () => {
      for (const f of mod.fns) out._fns.set(f.name, this._fn(f, out));
      return out;
    }, always);
    return out;
  }
  _fn(f: Fn<F>, out: Module<T>): Fn<T> {
    const g = new Fn<T>(out, f.name, this.to, false);
    // what each source value stands for: a target value, or a list of them
    const map = new Map<Value<any>, unknown>();
    let index = 0;
    const bmap = new Map<Block<F>, Block<T>>();
    return withBy(this.name, () => {
      for (const b of f.blocks) {
        const nb = g.addBlock(b.name);
        bmap.set(b, nb);
        // a block's side-table entries follow it (a value's do not: the lowering makes values of another IR)
        copyEntries(b, nb);
      }
      g.entry = bmap.get(f.entry)!;
      g.params = f.params.flatMap(p => {
        const n = this.many ? this._count(p as Val<F>) : 1;
        const qs = Array.from({ length: n }, (_, k) =>
          g._create(this.to.ops().get('param'), [], { index: index++ }, { origin: [p], type: n === 1 ? p._type : undefined }).named(p.name && n > 1 ? `${p.name}.${k}` : p.name),
        ) as Val<T>[];
        map.set(p, this.many ? qs : qs[0]);
        return qs;
      });
      const { rpo } = depthFirst(f.graph);
      const order = [...rpo, ...f.blocks.filter(b => !rpo.includes(b))];
      const phis: [Value<any>, any[]][] = [];
      const get = (a: Value<any>, v?: Value<any>): any => {
        if (!map.has(a))
          throw new TkError(`${this.name}: ${v ? `${v.ref} (${v.kind}) in ${v.block?.name}` : 'a case'} uses ${a.ref} before it is lowered`);
        return map.get(a);
      };
      // Ordinary blocks and nested bodies use the same cases, value mapping and provenance.
      const lower = (v: Value<any>, b: AnyBuilder): void => {
        b._origin = [v];
        if (v.kind === 'phi' && this.to.ops().has('phi') && !this.cases.has('phi')) {
          const q = b.phi();
          if (v.name) q.name = v.name;
          map.set(v, this.many ? [q] : q);
          phis.push([v, [q]]);
          return;
        }
        // in a lowering to many values the inputs of a phi are connected at the end: its case only makes the phis
        const phi = this.many && v.kind === 'phi';
        const args = (phi ? [] : v.args).map(a => get(a, v));
        const r = this._case(v, f)(v as any, b as BuilderOf<T>, args as any, bmap, inner);
        if (r instanceof Value) {
          if (v.name && !r.name && r.kind !== 'param') r.name = v.name;
          map.set(v, this.many ? [r as Val<T>] : (r as Val<T>));
        } else if (Array.isArray(r)) {
          if (!this.many) throw new TypeError(`${this.name}: the case for ${v.kind} returned a list: make the lowering with { many: true }`);
          r.forEach((x, k) => {
            if (!(x instanceof Value)) throw new TypeError(`${this.name}: the case for ${v.kind} returned a list with ${describe(x)} at ${k}`);
            if (v.name && !x.name) x.name = r.length > 1 ? `${v.name}.${k}` : v.name;
          });
          map.set(v, r.slice() as Val<T>[]);
        } else if (!this.many && r != null) map.set(v, r);
        if (phi) phis.push([v, ([] as any[]).concat(map.get(v) ?? [])]);
      };
      const inner: Inner = {
        body: (region, b, params = []) => {
          if (params.length !== region.params.length)
            throw new TkError(`${this.name}: a region of ${region.owner?.ref} has ${region.params.length} parameters, got ${params.length}`);
          region.params.forEach((p, i) => map.set(p, this.many && !Array.isArray(params[i]) ? [params[i]] : params[i]));
          const origin = b._origin;
          try {
            for (const v of region.values()) {
              if (v.kind === 'arg') continue;
              if (v.kind === 'yield') return v.args.map(a => get(a, v));
              lower(v, b);
            }
            throw new TkError(`${this.name}: a region of ${region.owner?.ref} does not end with yield`);
          } finally {
            b._origin = origin;
          }
        },
        get: v => get(v),
        set: (v, x) => void map.set(v, x),
      };
      for (const blk of order) {
        const b = makeBuilder(this.to, g, bmap.get(blk)!, { by: this.name }) as AnyBuilder;
        for (const v of blk.values()) lower(v, b);
      }
      for (const [v, qs] of phis)
        v.args.forEach((a, i) => {
          const xs = ([] as any[]).concat(map.get(a) ?? []);
          if (xs.length !== qs.length)
            throw new TkError(`${this.name}: ${v.ref} (phi) stands for ${qs.length} values, but its input ${a.ref} for ${xs.length}`);
          qs.forEach((q, k) => q.incoming(bmap.get(v.incomingBlocks![i] as Block<F>), xs[k]));
        });
      return g;
    });
  }
  _case(v: Value<F>, f: Fn<F>): LowerCase<F, T, any, any> {
    const c = this.cases.get(v.kind);
    if (c) return c as LowerCase<F, T, any, any>;
    const one = (x: any): any => (Array.isArray(x) ? x[0] : x);
    if (['br', 'cbr', 'ret'].includes(v.kind) && this.to.ops().has(v.kind)) {
      const tgt = (bmap: Map<Block<F>, Block<T>>, k: number) => bmap.get(v.targets![k])!;
      if (v.kind === 'br') return (_, b: any, __, bmap) => void b.br(tgt(bmap, 0));
      if (v.kind === 'cbr') return (_, b: any, [c], bmap) => void b.cbr(one(c), tgt(bmap, 0), tgt(bmap, 1));
      return (_, b: any, [x]: any[]) => {
        if (Array.isArray(x) && x.length !== 1) throw new TkError(`${this.name}: ret returns ${x.length} values: 'ret' needs a case of its own`);
        b.ret(one(x));
      };
    }
    const n = f.values(v.kind).length;
    throw new TkError(
      `${this.name} has no case for ${this.from.name} op '${v.kind}' (${n} value${n > 1 ? 's' : ''} in ${f.name}): ` +
        `add .op('${v.kind}', …)`,
    );
  }
}
