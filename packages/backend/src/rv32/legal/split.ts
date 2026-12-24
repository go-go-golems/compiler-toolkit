// split.ts — the engine of the type-splitting passes (v128 → four words, i64 → pairs, f64 → pairs): it rebuilds every
// function of a module in the legalized IR, with each value of the split type replaced by its i32 words: two (lo, hi)
// for i64 and f64, four (word k = bytes 4k … 4k+3) for v128.
//
// Why a rebuild and not an in-place pass: a function whose parameter is an i64 gets two parameters, and a toolkit
// function's parameters are fixed when it is made. (tk.lower has the same limit: one target value, and one target
// parameter, per source one.) So each function is made again with `mod.fn(name, params)`, and its values are built in
// reverse postorder with builders from `fn.builder(block)`, inside a module pass so that every new value records the
// pass as its actor.
//
// A source value maps to a list of target values: one, its words (two or four), or none (no result). A value with
// several results (a call, a pair load) maps to one list per result, which its `proj`s pick from. What the engine does
// by itself, for any split type T:
//   - parameters, block parameters, edge arguments, `ret` operands: flattened (a T becomes its words);
//   - `call`, `call_indirect`, `helper`: arguments flattened, results expanded (`ty` rewritten), a proj per result;
//     the tail calls: arguments flattened;
//   - `select` of a T: a select per word; `T.const`: two i32.const (i64, f64); `global.get`/`global.set` of a T
//     global: global.get_pair / global.set_pair (i64, f64), global.get_v128 / global.set_v128; `T.load` / `T.store`:
//     pair.load / pair.store (i64, f64);
//   - anything else whose arguments and result are not T: copied with the same attributes.
// Every other op that consumes or produces a T needs a case (v128.ts, i64.ts, f64.ts); a missing one is an error that
// names it.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Module } from '@go-go-golems/compiler-toolkit';
import { ARG_TYPE, typedParams } from '@go-go-golems/ctk-mid';
import type { ValType } from '@go-go-golems/ctk-mid';
import { flatTypes, hi32, lo32, wordsOf } from './boundary.ts';
import { WasmRv32 } from './ir.ts';

type AnyModule = Module<any>;

/** what a case gets besides the source value and a builder */
export interface Cx {
  /** the target values of a source value */
  parts(x: AnyValue): AnyValue[];
  /** the one target value of a source value that is not split */
  one(x: AnyValue): AnyValue;
  /** the two target values (lo, hi) of a source value of the split type */
  pair(x: AnyValue): [AnyValue, AnyValue];
  /** the four target values (words 0 … 3) of a source value of a split type of four words (v128) */
  quad(x: AnyValue): [AnyValue, AnyValue, AnyValue, AnyValue];
}
/** a case: build the replacement of v; return its target values (flattened over its results) */
export type Case = (v: AnyValue, b: AnyBuilder, cx: Cx) => AnyValue[];

export interface SplitSpec {
  /** the pass's name: the actor of every value it makes */
  name: string;
  /** the type that becomes i32 words (a pair; four for v128), or null to copy the module into the legalized IR unchanged */
  type: 'i64' | 'f64' | 'v128' | null;
  cases: Record<string, Case>;
}

const CALLS = new Set(['call', 'call_indirect', 'helper']);
const TAIL_CALLS = new Set(['tail.call', 'tail.call_indirect', 'tail.goto']);
/** the result types of a value with several results */
function tupleTypes(v: AnyValue): string[] {
  if (CALLS.has(v.kind)) return (v.attrs.ty as string).split(',');
  return ['i32', 'i32']; // pair.load, global.get_pair, f64.split
}

/** i32.const */
export const k32 = (b: AnyBuilder, n: number): AnyValue => b['i32.const'](n | 0);
/** a helper call; returns its results, one value each (a proj per result when there are several) */
export function helperCall(b: AnyBuilder, name: string, args: AnyValue[], results: string[]): AnyValue[] {
  const h = b.helper(...args, { sym: name, ty: results.join(',') });
  return results.length === 1 ? [h] : results.map((t, i) => b.proj(h, { index: i, ty: t }));
}

/**
 * The pass: a new module of the legalized IR, with every function rebuilt. `keepOrigins`: a new value's origin is the
 * value it was rebuilt from, so a trace can follow it. That keeps the source module alive, so it is off by default. The
 * function's own parameters have none.
 */
export function splitPass(spec: SplitSpec): (src: AnyModule, keepOrigins?: boolean) => AnyModule {
  return (src, keepOrigins = false) => {
    const out = WasmRv32.module() as AnyModule;
    const split = new Set<string>(src.meta.split ?? []);
    if (spec.type) split.add(spec.type);
    Object.assign(out.meta, src.meta, { split: [...split] });
    out.apply(tk.pass(spec.name).module(m => src.fns.forEach(f => rebuild(f, m, spec, keepOrigins))));
    return out;
  };
}

function rebuild(f: any, out: AnyModule, spec: SplitSpec, keepOrigins: boolean): void {
  const T = spec.type;
  const S = new Set<string>(T ? [T] : []);
  /** the words of a T */
  const N = T ? wordsOf(T) : 2;
  const words = new Array<ValType>(N).fill('i32');
  const flat = (ts: readonly string[]) => flatTypes(ts, S);
  const params: ValType[] = f.meta.params,
    results: ValType[] = f.meta.results;
  const g: any = out.fn(
    f.name,
    flat(params).map(() => null),
  );
  Object.assign(g.meta, f.meta, {
    params: flat(params),
    results: flat(results),
    wasm: f.meta.wasm ?? { params: [...params], results: [...results] },
  });

  const vals = new Map<AnyValue, AnyValue[]>();
  const tuples = new Map<AnyValue, AnyValue[][]>();
  const where = (v: AnyValue) => `${spec.name}: ${f.name}: ${v.ref} (${v.kind})`;
  const parts = (x: AnyValue): AnyValue[] => {
    const r = vals.get(x);
    if (!r) throw new Error(`${spec.name}: ${f.name}: ${x.ref} (${x.kind}) is used before it is rebuilt`);
    return r;
  };
  const one = (x: AnyValue): AnyValue => {
    const r = parts(x);
    if (r.length !== 1) throw new Error(`${where(x)} has ${r.length} parts, not one`);
    return r[0];
  };
  const pair = (x: AnyValue): [AnyValue, AnyValue] => {
    const r = parts(x);
    if (r.length !== 2) throw new Error(`${where(x)} has ${r.length} parts, not two`);
    return [r[0], r[1]];
  };
  const quad = (x: AnyValue): [AnyValue, AnyValue, AnyValue, AnyValue] => {
    const r = parts(x);
    if (r.length !== 4) throw new Error(`${where(x)} has ${r.length} parts, not four`);
    return [r[0], r[1], r[2], r[3]];
  };
  const flatArgs = (xs: AnyValue[]) => xs.flatMap(parts);
  const cx: Cx = { parts, one, pair, quad };

  // parameters
  let at = 0;
  f.params.forEach((p: AnyValue, i: number) => {
    const n = params[i] === T ? N : 1;
    vals.set(p, g.params.slice(at, at + n));
    at += n;
  });
  // blocks and their parameters
  const bmap = new Map<any, any>();
  for (const blk of f.blocks) bmap.set(blk, blk === f.entry ? g.entry : g.addBlock(blk.name));
  for (const blk of f.blocks) {
    if (!blk.params.length) continue;
    const tb = bmap.get(blk);
    const b = g.builder(tb);
    for (const p of blk.params) {
      const t = ARG_TYPE.get(p) as ValType;
      if (keepOrigins) b.origin(p);
      vals.set(p, typedParams(b, tb, t === T ? words : [t]));
    }
  }

  const terminator = (v: AnyValue, b: AnyBuilder) => {
    const edges = v.edges; // a getter that builds the whole list: read it once (a br_table can have thousands)
    const edge = (k: number) => bmap.get(edges[k].block).to(...flatArgs(edges[k].args));
    switch (v.kind) {
      case 'jump':
        b.jump(edge(0));
        return;
      case 'br':
        if (v.attrs.hint === undefined) b.br(one(v.own[0]), edge(0), edge(1));
        else b.br(one(v.own[0]), edge(0), edge(1), v.attrs.hint);
        return;
      case 'switch': {
        const cases: unknown[] = v.attrs.cases;
        b.switch(
          one(v.own[0]),
          cases.map((c, i) => [c, edge(i)]),
          edge(cases.length),
        );
        return;
      }
      case 'goto':
        b.branch('goto', [one(v.own[0])], edges.map((_: unknown, i: number) => edge(i)), { cases: v.attrs.cases });
        return;
      case 'ret':
        b.ret(...flatArgs(v.args));
        return;
      case 'unreachable':
        b.unreachable();
        return;
      case 'trap':
        b.trap();
        return;
    }
    throw new Error(`${where(v)}: no rebuild for this terminator`);
  };

  const callLike = (v: AnyValue, b: AnyBuilder): AnyValue[] => {
    const tys: string[] = v.attrs.ty === '' ? [] : v.attrs.ty.split(',');
    const legal = flat(tys);
    const args =
      v.kind === 'call_indirect'
        ? [...flatArgs(v.args.slice(0, -1)), one(v.args[v.args.length - 1])]
        : flatArgs(v.args);
    const c = b[v.kind](...args, { ...v.attrs, ty: legal.join(',') });
    if (legal.length === 0) return [];
    return legal.length === 1 ? [c] : legal.map((t, i) => b.proj(c, { index: i, ty: t }));
  };

  const generic = (v: AnyValue, b: AnyBuilder): AnyValue[] | null => {
    const kind = v.kind;
    if (kind === 'select' && v.type === T) {
      const a = parts(v.arg(0)),
        d = parts(v.arg(1)),
        c = one(v.arg(2));
      if (a.length !== N || d.length !== N) throw new Error(`${where(v)}: operands of ${a.length} and ${d.length} parts`);
      return a.map((x, i) => b.select(x, d[i], c));
    }
    if (T === 'v128' && kind === 'global.get' && v.attrs.ty === T) {
      const t = b['global.get_v128']({ global: v.attrs.global });
      return [0, 1, 2, 3].map(index => b.proj(t, { index, ty: 'i32' }));
    }
    if (T === 'v128' && kind === 'global.set' && v.arg(0).type === T) {
      b['global.set_v128'](...quad(v.arg(0)), { global: v.attrs.global });
      return [];
    }
    if (T === 'v128') return null;
    if (kind === `${T}.const`) {
      const x = BigInt(v.attrs.value ?? v.attrs.bits);
      return [k32(b, lo32(x)), k32(b, hi32(x))];
    }
    if (kind === 'global.get' && v.attrs.ty === T) {
      const t = b['global.get_pair']({ global: v.attrs.global });
      return [b.proj(t, { index: 0, ty: 'i32' }), b.proj(t, { index: 1, ty: 'i32' })];
    }
    if (kind === 'global.set' && v.arg(0).type === T) {
      b['global.set_pair'](...pair(v.arg(0)), { global: v.attrs.global });
      return [];
    }
    if (kind === `${T}.load`) {
      const t = b['pair.load'](one(v.arg(0)), { offset: v.attrs.offset, align: v.attrs.align });
      return [b.proj(t, { index: 0, ty: 'i32' }), b.proj(t, { index: 1, ty: 'i32' })];
    }
    if (kind === `${T}.store`) {
      b['pair.store'](one(v.arg(0)), ...pair(v.arg(1)), { offset: v.attrs.offset, align: v.attrs.align });
      return [];
    }
    return null;
  };

  const copy = (v: AnyValue, b: AnyBuilder): AnyValue[] => {
    if (T && (v.type === T || v.args.some((a: AnyValue) => a.type === T)))
      throw new Error(`${where(v)}: no legalization of this op for ${T} (add a case to the ${spec.name} pass)`);
    if (typeof b[v.kind] !== 'function') throw new Error(`${where(v)}: the legalized IR has no builder method for it`);
    const c = b[v.kind](...v.args.map(one), { ...v.attrs });
    return c.hasResult ? [c] : [];
  };

  const { rpo } = tk.std.depthFirst(f);
  const reached = new Set(rpo);
  const order = [...rpo, ...f.blocks.filter((blk: any) => !reached.has(blk))];
  for (const blk of order) {
    const b = g.builder(bmap.get(blk));
    for (const v of blk.values() as AnyValue[]) {
      if (v.kind === 'arg') continue;
      if (keepOrigins) b.origin(v);
      b.loc(v.loc ? v.loc.where : null, v.loc?.text);
      if (v.op.terminator) {
        terminator(v, b);
        continue;
      }
      if (v.kind === 'proj' && tuples.has(v.arg(0))) {
        vals.set(v, tuples.get(v.arg(0))![v.attrs.index]);
        continue;
      }
      const c = spec.cases[v.kind] as Case | undefined;
      const r = c ? c(v, b, cx) : CALLS.has(v.kind) ? callLike(v, b) : TAIL_CALLS.has(v.kind) ? (b[v.kind](...flatArgs(v.args), { ...v.attrs }), []) : (generic(v, b) ?? copy(v, b));
      if (v.type === 'tuple' && (c || CALLS.has(v.kind) || r.length !== 1)) {
        // one list per result: as many values as each result's type has parts
        const per: AnyValue[][] = [];
        let k = 0;
        for (const t of tupleTypes(v)) {
          const n = t === T ? N : 1;
          per.push(r.slice(k, k + n));
          k += n;
        }
        if (k !== r.length) throw new Error(`${where(v)}: ${r.length} values for the results ${tupleTypes(v).join(',')}`);
        tuples.set(v, per);
      } else vals.set(v, r);
    }
  }
}
