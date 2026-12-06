// cse.ts — common subexpressions (C3): an integer expression of locals and constants, such as the address `i << 2` of
// `a[i]`, or a load from such an address, computed more than once in one region (below) with nothing it depends on
// changed in between, is computed once into a fresh local (`local.tee` at its first evaluation) and read from it
// afterwards. The point is less the work saved than what the engines see: apps/wasm turns locals into SSA values, so
// the load and the store of `t = a[i]; a[i] = a[j]; a[j] = t` then use one address value, and its bounds-check passes
// (opt/checks.ts: merged and dominated checks) see that the store's check is the load's.
//
// Exact by construction. The arithmetic reads only locals and constants and cannot trap, so evaluating it once instead
// of several times changes nothing but the count, as long as no local it reads is written between its first
// evaluation and a reuse. A load is reused only while no store, call or memory.* op has run since it was evaluated
// (any of them may change memory: no alias analysis), and the reused load would have read the same address as the
// first, which did not trap. A region is the body of a function, `blk` or `loop` or an arm of an `if`; each is walked
// in evaluation order (operands before their op, left to right; label-less `seq`s are part of it), so within one
// execution of the region an occurrence is evaluated only after every earlier one (a branch leaves the region or
// restarts a loop's, and nothing is carried from one execution to the next). A nested region is walked on its own,
// and once passed it ends the reuse of what it may change. `volatile` is not tracked (CType keeps no qualifiers): two
// reads of a volatile object can become one, which in wasm, without memory-mapped devices or signals, nothing can
// observe.

import type { FuncOut, ModuleOut } from './codegen.ts';
import { locOf } from './emit.ts';
import { resultType } from './wir.ts';
import type { Node } from './wir.ts';
import { LOADS, STORES } from '@go-go-golems/ctk-wasm';

export const OPS = new Set<string>();
for (const w of ['i32', 'i64']) for (const o of ['add', 'sub', 'mul', 'and', 'or', 'xor', 'shl', 'shr_s', 'shr_u', 'rotl', 'rotr']) OPS.add(`${w}.${o}`);
for (const o of ['i32.wrap_i64', 'i64.extend_i32_s', 'i64.extend_i32_u', 'i32.extend8_s', 'i32.extend16_s']) OPS.add(o);
const LEAVES = new Set(['local.get', 'i32.const', 'i64.const']);

/** an expression of OPS over locals and constants, with at least one op and one local */
function candidate(v: Node): boolean {
  if (!OPS.has(v.kind)) return false;
  let local = false;
  const ok = (x: Node): boolean => {
    if (x.kind === 'local.get') return (local = true);
    if (LEAVES.has(x.kind)) return true;
    return OPS.has(x.kind) && x.args.every(ok);
  };
  return ok(v) && local;
}

export const keyOf = (v: Node): string =>
  `${v.kind}${JSON.stringify(v.attrs, (_, x) => (typeof x === 'bigint' ? `${x}n` : x))}(${v.args.map(keyOf).join(',')})`;

function readsOf(v: Node, out = new Set<number>()): Set<number> {
  if (v.kind === 'local.get') out.add((v.attrs as { local: number }).local);
  for (const a of v.args) readsOf(a, out);
  return out;
}
export function writesOf(v: Node, out = new Set<number>()): Set<number> {
  if (v.kind === 'local.set' || v.kind === 'local.tee') out.add((v.attrs as { local: number }).local);
  for (const a of v.args) writesOf(a, out);
  return out;
}
/** erase a replaced tree's nodes that nothing uses any more (a node still used, such as a reused operand, stays) */
export function eraseOrphans(v: Node): void {
  if (v.erased || v.uses.length) return;
  const kids = [...v.args];
  v.erase();
  for (const a of kids) eraseOrphans(a);
}

const meets = (a: Set<number>, b: Set<number>): boolean => {
  for (const x of a) if (b.has(x)) return true;
  return false;
};

const sizeOf = (v: Node): number => 1 + v.args.reduce((a: number, x: Node) => a + sizeOf(x), 0);
function nodesOf(v: Node, out: Set<Node>): void {
  out.add(v);
  for (const a of v.args) nodesOf(a, out);
}

interface Window {
  reads: Set<number>;
  /** a load: a store or a call ends its reuse */
  mem: boolean;
  occs: Node[];
}

const LOAD = new Set<string>(LOADS as readonly string[]);
/** ops after which memory may hold other values: stores, calls (the callee may store), memory.* (grow, copy, fill) */
const STORE = new Set<string>(STORES as readonly string[]);
const memKill = (k: string) => STORE.has(k) || k === 'call' || k === 'call_indirect' || k === 'memory.copy' || k === 'memory.fill' || k === 'memory.grow';
function killsMem(v: Node): boolean {
  return memKill(v.kind) || v.args.some(killsMem);
}
/** a load from a pure address (a local, a constant or a candidate): its value can be reused until memory changes */
const loadCandidate = (v: Node): boolean => {
  if (!LOAD.has(v.kind)) return false;
  const a = v.args[0];
  return a.kind === 'local.get' || a.kind === 'i32.const' || candidate(a);
};

/**
 * the CSE of one function, in rounds: a round shares the expressions that occur more than once, the largest first and
 * none inside another one shared in the same round (an expression nested in a shared one, `w + (i << 2)` in
 * `w + (i << 2) - 60`, is shared by the next round, where it occurs in the first copy and elsewhere). Returns the
 * number of expressions shared.
 */
export function cseFunction(f: FuncOut, opts: { loads?: boolean } = {}): number {
  let total = 0;
  for (let round = 0; round < 8; round++) {
    const n = cseRound(f, opts.loads ?? true);
    if (!n) break;
    total += n;
  }
  return total;
}

function cseRound(f: FuncOut, loads: boolean): number {
  const windows: Window[] = [];
  const regions: Node[][] = [[f.root]];
  while (regions.length) {
    const avail = new Map<string, Window>();
    const kill = (locals: Set<number> | null, mem: boolean) => {
      for (const [k, w] of avail) if ((locals && meets(w.reads, locals)) || (mem && w.mem)) avail.delete(k);
    };
    // the region in evaluation order (operands before the op, left to right); a nested `blk`, `loop` or `if` arm is a
    // region of its own (queued), and once passed it ends the reuse of what it may change
    const walk = (v: Node): void => {
      if (v.kind === 'blk' || v.kind === 'loop') {
        regions.push([...v.args]);
        kill(writesOf(v), killsMem(v));
        return;
      }
      if (v.kind === 'if') {
        walk(v.args[0]);
        regions.push([v.args[1]], [v.args[2]]);
        kill(writesOf(v), killsMem(v));
        return;
      }
      v.args.forEach(walk);
      const load = loads && loadCandidate(v);
      if (load || candidate(v)) {
        const k = keyOf(v);
        let win = avail.get(k);
        if (!win) {
          avail.set(k, (win = { reads: readsOf(v), mem: load, occs: [] }));
          windows.push(win);
        }
        win.occs.push(v);
      }
      if (v.kind === 'local.set' || v.kind === 'local.tee') kill(new Set([(v.attrs as { local: number }).local]), false);
      if (memKill(v.kind)) kill(null, true);
    };
    regions.pop()!.forEach(walk);
  }
  let n = 0;
  const claimed = new Set<Node>();
  const chosen = windows.filter(w => w.occs.length >= 2).sort((a, b) => sizeOf(b.occs[0]) - sizeOf(a.occs[0]));
  for (const win of chosen) {
    if (win.occs.some(v => claimed.has(v))) continue;
    for (const v of win.occs) nodesOf(v, claimed);
    const [first, ...rest] = win.occs;
    const t = resultType(first.kind) as FuncOut['locals'][number];
    f.locals.push(t);
    const local = f.params.length + f.locals.length - 1;
    const copy = (b: any, v: Node): Node => {
      const kids = v.args.map((a: Node) => copy(b, a));
      const loc = locOf(v);
      b.loc(loc?.where ?? null, loc?.text);
      return b[v.kind](...kids, { ...(v.attrs as object) });
    };
    first.replaceWith((b: any) => {
      const e = copy(b, first);
      const loc = locOf(first);
      b.loc(loc?.where ?? null, loc?.text);
      return b['local.tee'](e, { local });
    });
    for (const a of first.args) eraseOrphans(a);
    for (const v of rest) {
      const loc = locOf(v);
      v.replaceWith((b: any) => {
        b.loc(loc?.where ?? null, loc?.text);
        return b['local.get']({ local });
      });
      for (const a of v.args) eraseOrphans(a);
    }
    n++;
  }
  return n;
}

export function cse(m: ModuleOut, opts: { loads?: boolean } = {}): number {
  let n = 0;
  for (const f of m.funcs) n += cseFunction(f, opts);
  return n;
}
