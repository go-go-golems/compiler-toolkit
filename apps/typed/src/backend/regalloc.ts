// regalloc.ts — linear-scan register allocation (Poletto and Sarkar) over an `rv32` function. What gets a location:
// each local (one location for its whole life, as locals are not SSA) and each temporary (an instruction's result).
// What does not: `lget` (it is its local), `li 0` (it is x0), a comparison fused into the branch that uses it, a
// tuple, a record call (its leaves get locations).
//
// Positions: the function's values in block order, value i at 2i; a block spans [first - 1, last + 1]. A temporary
// lives from its definition (a leaf from its call) to the last instruction that reads it; a local from the first to
// the last point where it is defined, read or live (local liveness, liveness.ts), one range without holes. An
// interval that strictly contains a call must survive it: it gets a callee-saved register (s0-s11, fs0-fs11) or a
// stack slot. Others prefer the caller-saved registers (t0-t2, a0-a7, ft0-ft7, fa0-fa7). When none is free, the
// interval that ends last (this one or an active one) goes to the stack for its whole life.
//
// t3-t6 and ft8-ft11 are never allocated: the emitter's scratch (reloads, parallel moves, pseudo-instructions).

import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import { clsOf, isZeroLi, type Cls } from './rv32.ts';
import { localLiveness } from './liveness.ts';
import { argumentLocations, resultLocations, type Location } from './ilp32f.ts';

const regOf = (l: Location): number => (l.cls === 'f' ? 32 + (l as { reg: number }).reg : (l as { reg: number }).reg);

export const X_CALLER: readonly number[] = [5, 6, 7, 10, 11, 12, 13, 14, 15, 16, 17];
export const X_CALLEE: readonly number[] = [9, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 8];
export const F_CALLER: readonly number[] = [32, 33, 34, 35, 36, 37, 38, 39, 42, 43, 44, 45, 46, 47, 48, 49];
export const F_CALLEE: readonly number[] = [40, 41, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59];
export const CALLEE_SAVED: ReadonlySet<number> = new Set([...X_CALLEE, ...F_CALLEE]);

/** a location: a physical register (x_n is n, f_n is 32 + n) or a spill slot (its index) */
export type Loc = { reg: number } | { slot: number };

export interface Interval {
  /** a local's index, or a temporary */
  readonly key: number | AnyValue;
  readonly cls: Cls;
  start: number;
  end: number;
  crossesCall: boolean;
  /** the register the convention puts it in (a parameter, a call's result or argument, a returned value) */
  hint?: number;
  loc?: Loc;
}

export interface Allocation {
  /** each local's location (locals that are never read or written have none) */
  local: Map<number, Loc>;
  /** each allocated temporary's location */
  temp: Map<AnyValue, Loc>;
  /** spill slots used */
  slots: number;
  /** callee-saved registers the function writes */
  saved: number[];
  /** whether the function calls (and so saves ra) */
  calls: boolean;
  /** the branch each fused comparison belongs to */
  fused: Set<AnyValue>;
  intervals: Interval[];
}

/** a comparison whose only use is the condition of a branch in its block: the branch tests it directly */
export const isFused = (v: AnyValue): boolean =>
  v.kind === 'cmp' && v.uses.length === 1 && v.uses[0].kind === 'br' && v.uses[0].args[0] === v && v.uses[0].block === v.block;

/** whether a value gets a location of its own */
export const hasLocation = (v: AnyValue): boolean =>
  clsOf(v) !== null && v.kind !== 'lget' && !isZeroLi(v) && !isFused(v) && v.kind !== 'param';

export function allocate(fn: any): Allocation {
  const blocks: any[] = fn.blocks;
  const pos = new Map<AnyValue, number>();
  const span = new Map<any, [number, number]>();
  let i = 0;
  for (const b of blocks) {
    const first = i;
    for (const v of b.values()) pos.set(v, 2 * i++);
    span.set(b, [2 * first - 1, 2 * i - 1]);
  }
  const fused = new Set<AnyValue>();
  for (const v of fn.values()) if (isFused(v)) fused.add(v);
  // where a value's operands are read: a fused comparison's at its branch, a tuple's at its return
  const readAt = (u: AnyValue): number => (fused.has(u) || u.kind === 'tuple' ? pos.get(u.uses[0])! : pos.get(u)!);

  const locals = new Map<number, Interval>(),
    temps = new Map<AnyValue, Interval>();
  const touch = (L: number, cls: Cls, p: number) => {
    const it = locals.get(L);
    if (!it) locals.set(L, { key: L, cls, start: p, end: p, crossesCall: false });
    else {
      it.start = Math.min(it.start, p);
      it.end = Math.max(it.end, p);
    }
  };
  const localCls = (L: number): Cls => (fn.meta.locals[L]?.type === 'f32' ? 'f' : 'x');
  const calls: number[] = [];
  const nparams = (fn.meta.sig.params as string[]).length;
  for (const v of fn.values()) {
    const p = pos.get(v)!;
    if (v.kind === 'call' || v.kind === 'callr') calls.push(p);
    if (v.kind === 'lset') touch(v.attrs.local, localCls(v.attrs.local), p);
    if (hasLocation(v)) {
      const start = v.kind === 'leaf' ? pos.get(v.args[0])! : p;
      temps.set(v, { key: v, cls: clsOf(v)!, start, end: start, crossesCall: false });
    }
  }
  for (const u of fn.values()) {
    if (u.kind === 'leaf') continue; // a leaf reads nothing: its call writes it
    const r = readAt(u);
    for (const a of u.args) {
      if (a.kind === 'lget') touch(a.attrs.local, localCls(a.attrs.local), r);
      const it = temps.get(a);
      if (it) it.end = Math.max(it.end, r);
    }
  }
  // live ranges across blocks; parameters are written before the first instruction
  const live = localLiveness(fn);
  for (const b of blocks) {
    const [s, e] = span.get(b)!;
    for (const L of live.in(b)) if (locals.has(L)) touch(L, localCls(L), s);
    for (const L of live.out(b)) if (locals.has(L)) touch(L, localCls(L), e);
  }
  for (const [L, it] of locals) if (L < nparams) it.start = -2;
  // hints: where the convention has the value anyway
  const paramLocs = argumentLocations(fn.meta.sig.params);
  for (const [L, it] of locals) if (L < nparams && paramLocs[L].cls !== 'stack') it.hint = regOf(paramLocs[L]);
  for (const [v, it] of temps) {
    if (v.kind === 'call') it.hint = v.attrs.f ? 42 : 10;
    else if (v.kind === 'leaf') {
      const l = resultLocations(fn.module.fn(v.args[0].attrs.callee).meta.sig.results)[v.attrs.k];
      if (l.cls !== 'stack') it.hint = regOf(l);
    } else if (v.uses.length === 1) {
      const u = v.uses[0];
      if (u.kind === 'call' || u.kind === 'callr') {
        const l = argumentLocations(fn.module.fn(u.attrs.callee).meta.sig.params)[u.args.indexOf(v)];
        if (l.cls !== 'stack') it.hint = regOf(l);
      } else if (u.kind === 'ret') it.hint = fn.meta.sig.result === 'f32' ? 42 : 10;
    }
  }

  const all = [...locals.values(), ...temps.values()];
  for (const it of all) it.crossesCall = calls.some(c => it.start < c && c < it.end);
  all.sort((a, b) => a.start - b.start || a.end - b.end);

  const active: Interval[] = [];
  const free = new Set<number>([...X_CALLER, ...X_CALLEE, ...F_CALLER, ...F_CALLEE]);
  let slots = 0;
  const used = new Set<number>();
  for (const it of all) {
    for (let k = active.length - 1; k >= 0; k--)
      if (active[k].end < it.start) {
        free.add((active[k].loc as { reg: number }).reg);
        active.splice(k, 1);
      }
    const pools =
      it.cls === 'x' ? (it.crossesCall ? [X_CALLEE] : [X_CALLER, X_CALLEE]) : it.crossesCall ? [F_CALLEE] : [F_CALLER, F_CALLEE];
    let reg = -1;
    if (it.hint !== undefined && free.has(it.hint) && pools.some(p => p.includes(it.hint!))) reg = it.hint;
    else for (const pool of pools) {
      for (const r of pool)
        if (free.has(r)) {
          reg = r;
          break;
        }
      if (reg >= 0) break;
    }
    if (reg >= 0) {
      free.delete(reg);
      it.loc = { reg };
      used.add(reg);
      active.push(it);
      continue;
    }
    // no register: the interval that ends last, among the active ones whose register this one could take, spills
    const allowed = new Set(pools.flat());
    let victim: Interval | null = null;
    for (const a of active)
      if (a.cls === it.cls && allowed.has((a.loc as { reg: number }).reg) && (!victim || a.end > victim.end)) victim = a;
    if (victim && victim.end > it.end) {
      it.loc = victim.loc;
      victim.loc = { slot: slots++ };
      active.splice(active.indexOf(victim), 1);
      active.push(it);
    } else it.loc = { slot: slots++ };
  }
  const local = new Map<number, Loc>(),
    temp = new Map<AnyValue, Loc>();
  for (const [L, it] of locals) local.set(L, it.loc!);
  for (const [v, it] of temps) temp.set(v, it.loc!);
  return {
    local,
    temp,
    slots,
    saved: [...used].filter(r => CALLEE_SAVED.has(r)).sort((a, b) => a - b),
    calls: calls.length > 0,
    fused,
    intervals: all,
  };
}
