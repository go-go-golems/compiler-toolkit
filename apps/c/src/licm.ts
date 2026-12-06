// licm.ts — loop-invariant code motion (C3). apps/wasm has no LICM of its own: an arithmetic expression whose locals a
// loop does not write, such as the row offset `i * 768` of `C[i][j]` in the `j` loop, or the address 0x4400 of a
// global table, is computed again in every iteration (on RV32 a constant above 2047 is a `lui` and an `addi`). This
// pass computes such expressions once, into a fresh local set just before the `loop`, and reads the local inside.
//
// Two steps per loop, innermost loops first (what an inner loop hoists lands in the outer loop's body, where the outer
// loop's turn can move it further out):
//  1. Sums are regrouped so that their invariant terms form one subtree: `(i * 768 + j * 8) + 0x24400` becomes
//     `j * 8 + (i * 768 + 0x24400)`. The flattened terms of a maximal i32.add tree keep their order except the
//     invariant ones, which move to the end; an invariant term reads no local the loop writes and cannot trap or have
//     an effect, so where it is evaluated does not matter, and the other terms keep their relative order. A load's or
//     store's offset too large for an RV32 immediate (above 2047) is one more invariant term of its address (offset 0
//     then); this undoes, inside loops, the peephole that folded `x + c` into the offset. Only sums whose invariant
//     part is worth a register (below) are regrouped.
//  2. Maximal invariant subtrees worth a register are hoisted: the same expression (keyOf) once per loop. Worth a
//     register: an op with two operands that are not constants, or at least two ops, or a constant outside an RV32
//     immediate's range; `x + 4`, `x << 2` and small constants are cheaper to recompute than to keep. At most
//     MAX_HOISTS expressions per loop, the most used first: each one is a local live across the whole loop, which
//     takes a register (or a spill) in every iteration. Without the bound, a function in the basic-block scheme
//     (codegen.ts cfgBody), whose one loop is the dispatch loop around all of its blocks, had every invariant
//     expression of the function hoisted: 1,125 locals out of one loop of a Csmith program (CTK-011 P3), which made it
//     9 times slower on apps/wasm's interpreter than without licm and too large for the x86-64 backend's register
//     allocator. The rest stay in the loop (an outer loop may still hoist them).
//
// Exact by construction: an invariant expression has the same value in every iteration as before the loop (it reads
// only locals the loop does not write, and the loop's body runs only after the hoisted code), and it can neither trap
// nor have an effect, so computing it once before the loop, even if the loop's body would not have reached it, changes
// nothing observable. The wraparound caveat of unfolding an offset is the one of the peephole it undoes: the address
// of an access to a C object does not wrap.

import type { FuncOut, ModuleOut } from './codegen.ts';
import { locOf } from './emit.ts';
import { LOADS, STORES } from '@go-go-golems/ctk-wasm';
import { resultType } from './wir.ts';
import type { Node } from './wir.ts';
import { OPS, eraseOrphans, keyOf, writesOf } from './cse.ts';

const IMM = (c: number) => c >= -2048 && c <= 2047;
/** the most expressions hoisted out of one loop (see the header, step 2); no loop of apps/wasm's benchmarks has more */
export const MAX_HOISTS = 8;
const LOAD = new Set<string>(LOADS as readonly string[]);
const STORE = new Set<string>(STORES as readonly string[]);

/** a tree of OPS over constants and locals not in `written` */
export function invariant(v: Node, written: Set<number>): boolean {
  if (v.kind === 'local.get') return !written.has((v.attrs as { local: number }).local);
  if (v.kind === 'i32.const' || v.kind === 'i64.const') return true;
  return OPS.has(v.kind) && v.args.every((a: Node) => invariant(a, written));
}

const isConst = (v: Node) => v.kind === 'i32.const' || v.kind === 'i64.const';
const bigConst = (v: Node) => v.kind === 'i32.const' && !IMM((v.attrs as { value: number }).value);

/** worth a register (see the header); v is an invariant tree */
function worth(v: Node): boolean {
  if (bigConst(v)) return true;
  if (!OPS.has(v.kind)) return false;
  const ops = (x: Node): number => (OPS.has(x.kind) ? 1 + x.args.reduce((a: number, y: Node) => a + ops(y), 0) : 0);
  if (ops(v) >= 2) return true;
  return v.args.filter((a: Node) => !isConst(a) || bigConst(a)).length >= 2 || v.args.some(bigConst);
}

const terms = (v: Node): Node[] => (v.kind === 'i32.add' ? [...terms(v.args[0]), ...terms(v.args[1])] : [v]);

export function copyTree(b: any, v: Node): Node {
  const kids = v.args.map((a: Node) => copyTree(b, a));
  const loc = locOf(v);
  b.loc(loc?.where ?? null, loc?.text);
  return b[v.kind](...kids, { ...(v.attrs as object) });
}

/** the post-order list of a tree's loops (inner loops before the loops around them) */
export function loopsOf(v: Node, out: Node[] = []): Node[] {
  for (const a of v.args) loopsOf(a, out);
  if (v.kind === 'loop') out.push(v);
  return out;
}

/** step 1 on one loop: regroup sums (and large offsets); returns the number of sums regrouped */
function regroup(loop: Node, written: Set<number>): number {
  const sums: { v: Node; access: boolean }[] = [];
  const find = (v: Node, parent: Node | null) => {
    if ((LOAD.has(v.kind) || STORE.has(v.kind)) && (v.attrs as { offset: number }).offset > 2047) sums.push({ v, access: true });
    else if (v.kind === 'i32.add' && parent?.kind !== 'i32.add') sums.push({ v, access: false });
    v.args.forEach((a: Node) => find(a, v));
  };
  loop.args.forEach((a: Node) => find(a, loop));
  let n = 0;
  for (const { v, access } of sums) {
    if (v.erased) continue;
    const addr = access ? v.args[0] : v;
    const ts = terms(addr);
    const offset = access ? (v.attrs as { offset: number }).offset : 0;
    const inv = ts.filter(t => invariant(t, written) && !(isConst(t) && IMM((t.attrs as { value: number }).value)));
    const small = ts.filter(t => t.kind === 'i32.const' && IMM((t.attrs as { value: number }).value));
    const rest = ts.filter(t => !inv.includes(t) && !small.includes(t));
    if (!rest.length && !access) continue; // wholly invariant: step 2 hoists it whole
    if (!access && (inv.length < 2 && !(inv.length === 1 && worth(inv[0])))) continue;
    if (access && !inv.length && offset <= 2047) continue;
    const c = small.reduce((a, t) => (a + (t.attrs as { value: number }).value) | 0, 0);
    const old = access ? addr : null;
    const loc = locOf(v);
    v.replaceWith((b: any) => {
      b.loc(loc?.where ?? null, loc?.text);
      const sum = (xs: Node[]): Node | null => xs.reduce<Node | null>((a, x) => (a ? b['i32.add'](a, x) : x), null);
      const invParts = inv.map(t => copyTree(b, t));
      if (access && offset) invParts.push(b['i32.const'](offset | 0));
      const I = sum(invParts);
      let e = sum([...rest, ...(I ? [I] : [])])!;
      let off = 0;
      if (c > 0 && access) off = c;
      else if (c !== 0) e = b['i32.add'](e, b['i32.const'](c));
      if (!access) return e;
      const a = v.attrs as { offset: number; align: number };
      return STORE.has(v.kind) ? b[v.kind](e, v.args[1], { offset: off, align: a.align }) : b[v.kind](e, { offset: off, align: a.align });
    });
    if (old) eraseOrphans(old);
    else for (const a of v.args) eraseOrphans(a);
    n++;
  }
  return n;
}

/** step 2 on one loop: hoist; returns the number of expressions hoisted */
function hoist(f: FuncOut, loop: Node, written: Set<number>): number {
  const groups = new Map<string, Node[]>();
  const find = (v: Node) => {
    if (invariant(v, written)) {
      if (worth(v)) {
        const k = keyOf(v);
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k)!.push(v);
      }
      return;
    }
    v.args.forEach(find);
  };
  loop.args.forEach(find);
  if (!groups.size) return 0;
  const chosen = [...groups.values()]
    .map((occs, i) => ({ occs, i }))
    .sort((x, y) => y.occs.length - x.occs.length || x.i - y.i)
    .slice(0, MAX_HOISTS)
    .sort((x, y) => x.i - y.i)
    .map(x => x.occs);
  const hoisted = chosen.map(occs => {
    const t = (isConst(occs[0]) ? occs[0].kind.slice(0, 3) : resultType(occs[0].kind)) as FuncOut['locals'][number];
    f.locals.push(t);
    return { occs, local: f.params.length + f.locals.length - 1 };
  });
  const loc = locOf(loop);
  const body = [...loop.args];
  loop.replaceWith((b: any) => {
    b.loc(loc?.where ?? null, loc?.text);
    const sets = hoisted.map(h => b['local.set'](copyTree(b, h.occs[0]), { local: h.local }));
    b.loc(loc?.where ?? null, loc?.text);
    return b.seq(...sets, b.loop(...body, { ...(loop.attrs as object) }));
  });
  for (const h of hoisted)
    for (const v of h.occs) {
      const l = locOf(v);
      v.replaceWith((b: any) => {
        b.loc(l?.where ?? null, l?.text);
        return b['local.get']({ local: h.local });
      });
      for (const a of v.args) eraseOrphans(a);
    }
  return hoisted.length;
}

export function licmFunction(f: FuncOut): { regrouped: number; hoisted: number } {
  let regrouped = 0,
    hoisted = 0;
  for (const loop of loopsOf(f.root)) {
    const written = writesOf(loop);
    regrouped += regroup(loop, written);
    hoisted += hoist(f, loop, written);
  }
  return { regrouped, hoisted };
}

export function licm(m: ModuleOut): { regrouped: number; hoisted: number } {
  const n = { regrouped: 0, hoisted: 0 };
  for (const f of m.funcs) {
    const r = licmFunction(f);
    n.regrouped += r.regrouped;
    n.hoisted += r.hoisted;
  }
  return n;
}
