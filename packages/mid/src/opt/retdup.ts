// opt/retdup.ts — small return blocks copied per incoming edge (tail duplication), on mid (CTK-007 R4; the RV32
// pipeline runs it).
//
// A function's paths often meet in one small block that returns (`end: %r = add %a, %b; ret %r`). Its parameters
// then live on every path into it, and when one path calls, the allocator gives them callee-saved registers, which
// the other paths must also write: a recursive function's base case (fib's `n < 2`) then needs the whole frame
// (stack check, saves, restores) to return its argument. With a copy of the block for each incoming edge, each path
// has its own parameters, and a path without calls touches no callee-saved register, so the emitter can leave the
// frame out of it (emit.ts's shrink-wrapping). Exact: the copy computes the same values from the same arguments.
//
// For the same reason a constant of the entry block whose uses are all in one other block moves there (Wasm's locals
// start at 0, so translation puts their zeros in the entry block, where the allocator gives them the callee-saved
// register of the loop they flow into).

import type { AnyBuilder, AnyValue, Block, Fn, Module } from '@go-go-golems/compiler-toolkit';
import { ARG_TYPE, typedParams } from '../ir.ts';
import type { ValType } from '../module.ts';

type V = AnyValue;
type AnyBlock = Block<any>;
interface EdgeOf {
  block: AnyBlock;
  args: V[];
}

/** return blocks with at most this many values (parameters and the ret included) are copied */
export const MAX_RET_BLOCK = 6;

function copyValue(b: AnyBuilder, v: V, map: (x: V) => V): V {
  const args = (v.args as V[]).map(map);
  const names = v.op.attrNames as string[];
  const attrs: Record<string, unknown> = {};
  for (const n of names) if ((v.attrs as Record<string, unknown>)[n] !== undefined) attrs[n] = (v.attrs as Record<string, unknown>)[n];
  return names.length ? (b as any)[v.kind](...args, attrs) : (b as any)[v.kind](...args);
}

const CONSTS: ReadonlySet<string> = new Set(['i32.const', 'i64.const', 'f32.const', 'f64.const']);

/** Copy each small return block once per incoming edge after the first. Returns the number of copies. */
export function duplicateReturns(ir: Module<any>): number {
  let n = 0;
  for (const fn of ir.fns as Fn<any>[]) {
    // constants of the entry block used in one other block only: moved to that block
    for (const v of [...(fn.entry.values() as V[])]) {
      if (!CONSTS.has(v.kind) || !v.uses.length) continue;
      const at = new Set((v.uses as V[]).map(u => u.block));
      const B = [...at][0] as AnyBlock;
      if (at.size !== 1 || B === fn.entry) continue;
      const first = (B.values() as V[]).find(u => u.kind !== 'arg' && (v.uses as V[]).includes(u));
      v.moveTo(B, first ? { before: first } : {});
    }
    for (const R of [...fn.blocks]) {
      const vs = R.values() as V[];
      const t = R.terminator as V | null;
      if (!t || t.kind !== 'ret' || R === fn.entry || vs.length > MAX_RET_BLOCK) continue;
      if (vs.some(v => v.kind !== 'arg' && v !== t && !v.pure)) continue; // pure values only
      // the edges into R, from every terminator (a terminator may have several)
      const edges: [V, number][] = [];
      for (const b of fn.blocks) {
        const bt = b.terminator as V | null;
        ((bt?.edges as EdgeOf[] | undefined) ?? []).forEach((e, k) => e.block === R && edges.push([bt!, k]));
      }
      if (edges.length < 2) continue;
      for (const [bt, k] of edges.slice(1)) {
        if (bt.kind === 'switch' || bt.kind === 'goto') continue;
        const C = fn.addBlock(`${R.name}.d`, { after: R });
        const bb = fn.builder(C) as unknown as AnyBuilder;
        const ps = typedParams(bb, C, (R.params as V[]).map(p => ARG_TYPE.get(p) as ValType));
        const map = new Map<V, V>((R.params as V[]).map((p, i) => [p, ps[i]!]));
        const m = (x: V) => map.get(x) ?? x;
        for (const v of vs) {
          if (v.kind === 'arg') continue;
          if (v === t) bb.ret(...(t.args as V[]).map(m));
          else map.set(v, copyValue(bb, v, m));
        }
        const e = (bt.edges as EdgeOf[])[k]!;
        bt.setEdge(k, C.to(...e.args));
        n++;
      }
    }
  }
  return n;
}
