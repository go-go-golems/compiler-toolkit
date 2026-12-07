// sr.ts — strength reduction of induction-variable addresses (C3). In `do i++; while (v[i] < pivot);` the address
// `v + (i << 2)` is a shift and an add in every iteration; LLVM walks a pointer instead (`p += 4`), one add. This pass
// does the same on the wasm tree: in a loop where a local i is written exactly once, by `i = i + c` (c a constant), each
// expression `X + (i << k)` with X loop-invariant (licm.ts) becomes a fresh local p, set to `X + (i << k)` just before
// the loop, and the write of i becomes `i = i + c; p = p + (c << k)`.
//
// Exact by construction, in wrapping i32 arithmetic: before the loop p = X + (i << k); the only write of i in the loop is
// followed at once by p = p + (c << k), so p = X + ((i + c) << k) again (shifting and adding are linear modulo 2^32),
// and nothing can run between the two writes (`i + c` neither branches nor calls). Everywhere else in the loop p equals
// `X + (i << k)`, and X has the same value everywhere in the loop as before it. i itself is kept (it
// may be read after the loop). The write must be in the loop itself, not in an inner loop, and the loop must read i
// nowhere but in its write and in the addresses: apps/wasm's check passes derive the range of an index that a loop's
// condition bounds and drop the address's bounds check, and a pointer walked in its place has no such range, so the
// check would come back (sha256's schedule loop, `i < 64`, lost 12% that way).
//
// The pointers start before the outermost loop around that one in which the write is still the only write of i and X
// is invariant, and replace the addresses everywhere in it: in quicksort's partition, `do i++; while (v[i] < pivot);`
// is inside the loop that then swaps v[i] and v[j], which reads the same pointers instead of computing the addresses
// again. The same argument holds there: the pointers equal their addresses everywhere in that loop.
//
// Runs after licm.ts (X is often a local LICM made, such as a global array's address) and before cse.ts. The gain is
// one instruction per address per iteration (a shift and an add become one add); with k = 0 there is none, so only
// k in 1..3 (the element sizes 2, 4 and 8).

import type { FuncOut, ModuleOut } from './codegen.ts';
import { locOf } from '@go-go-golems/ctk-wasm';
import type { Node } from '@go-go-golems/ctk-wasm';
import { eraseOrphans, keyOf, writesOf } from './cse.ts';
import { copyTree, invariant, loopsOf } from './licm.ts';

const localOf = (v: Node) => (v.attrs as { local: number }).local;
const valueOf = (v: Node) => (v.attrs as { value: number }).value;

/** the local.set and local.tee nodes of local l in a tree, and whether each is inside a loop of the tree */
function writesTo(v: Node, l: number, inner = false, out: { w: Node; inner: boolean }[] = []): { w: Node; inner: boolean }[] {
  if ((v.kind === 'local.set' || v.kind === 'local.tee') && localOf(v) === l) out.push({ w: v, inner });
  for (const a of v.args) writesTo(a, l, inner || a.kind === 'loop', out);
  return out;
}

interface Group {
  k: number;
  x: Node;
  occs: Node[];
  local: number;
}

const typeOf = (f: FuncOut, l: number) => (l < f.params.length ? f.params[l] : f.locals[l - f.params.length]);
const reads = (v: Node, l: number): number => (v.kind === 'local.get' && localOf(v) === l ? 1 : 0) + v.args.reduce((n: number, a: Node) => n + reads(a, l), 0);

/** the addresses X + (i << k) in a loop (either order of the operands), X invariant there, by (k, X) */
function addresses(loop: Node, i: number): Map<string, Group> {
  const written = writesOf(loop);
  const groups = new Map<string, Group>();
  const find = (v: Node) => {
    if (v.kind === 'i32.add') {
      for (const [s, x] of [
        [v.args[1], v.args[0]],
        [v.args[0], v.args[1]],
      ] as [Node, Node][]) {
        if (s.kind !== 'i32.shl' || s.args[0].kind !== 'local.get' || localOf(s.args[0]) !== i || s.args[1].kind !== 'i32.const') continue;
        const k = valueOf(s.args[1]);
        if (k < 1 || k > 3 || !invariant(x, written)) continue;
        const key = `${k}:${keyOf(x)}`;
        if (!groups.has(key)) groups.set(key, { k, x, occs: [], local: -1 });
        groups.get(key)!.occs.push(v);
        return;
      }
    }
    v.args.forEach(find);
  };
  loop.args.forEach(find);
  return groups;
}

/** one induction variable of one loop; false when there is none left to reduce */
function srOnce(f: FuncOut): boolean {
  const parent = new Map<Node, Node>();
  const link = (v: Node) => v.args.forEach((a: Node) => (parent.set(a, v), link(a)));
  link(f.root);
  for (const loop of loopsOf(f.root)) {
    for (const i of writesOf(loop)) {
      if (typeOf(f, i) !== 'i32') continue;
      // written once in this loop, not in an inner loop (there it would move once per inner iteration), by i = i + c
      const ws = writesTo(loop, i);
      if (ws.length !== 1 || ws[0].inner || ws[0].w.kind !== 'local.set') continue;
      const set = ws[0].w;
      const e = set.args[0];
      if (e.kind !== 'i32.add' || e.args[0].kind !== 'local.get' || localOf(e.args[0]) !== i || e.args[1].kind !== 'i32.const') continue;
      const c = valueOf(e.args[1]);
      const inLoop = [...addresses(loop, i).values()];
      if (!inLoop.length) continue;
      // read nowhere else in the loop (see the header: the bounds checks)
      if (loop.args.reduce((n: number, a: Node) => n + reads(a, i), 0) !== 1 + inLoop.reduce((n, g) => n + g.occs.length, 0)) continue;
      // the scope: the outermost loop around this one in which this is still the only write of i and every X is
      // invariant; the pointers start before it, and replace the addresses everywhere in it
      let scope = loop;
      for (let a = parent.get(loop); a; a = parent.get(a)) {
        if (a.kind !== 'loop') continue;
        if (writesTo(a, i).length !== 1) break;
        const wa = writesOf(a);
        if (!inLoop.every(g => invariant(g.x, wa))) break;
        scope = a;
      }
      const gs = [...addresses(scope, i).values()];
      reduce(f, scope, set, i, c, gs);
      return true;
    }
  }
  return false;
}

function reduce(f: FuncOut, scope: Node, set: Node, i: number, c: number, gs: Group[]): void {
  for (const g of gs) {
    f.locals.push('i32');
    g.local = f.params.length + f.locals.length - 1;
  }
  const at = (b: any, v: Node) => {
    const loc = locOf(v);
    b.loc(loc?.where ?? null, loc?.text);
  };
  // the pointers move with i
  const value = set.args[0];
  set.replaceWith((b: any) => {
    at(b, set);
    return b.seq(
      b['local.set'](value, { local: i }),
      ...gs.map(g => b['local.set'](b['i32.add'](b['local.get']({ local: g.local }), b['i32.const']((c << g.k) | 0)), { local: g.local })),
    );
  });
  for (const g of gs)
    for (const v of g.occs) {
      const old = [...v.args];
      v.replaceWith((b: any) => {
        at(b, v);
        return b['local.get']({ local: g.local });
      });
      for (const a of old) eraseOrphans(a);
    }
  // and start before the scope (whose body now holds the updates and the reads)
  const body = [...scope.args];
  scope.replaceWith((b: any) => {
    at(b, scope);
    const sets = gs.map(g => b['local.set'](b['i32.add'](copyTree(b, g.x), b['i32.shl'](b['local.get']({ local: i }), b['i32.const'](g.k))), { local: g.local }));
    at(b, scope);
    return b.seq(...sets, b.loop(...body, { ...(scope.attrs as object) }));
  });
}

export function srFunction(f: FuncOut): number {
  let n = 0;
  // each step removes every address X + (i << k) of one variable from a loop, and makes none inside a loop it could
  // reduce again (the pointers' first values are outside the scope, which was the largest possible); the bound is a guard
  while (n < 1000 && srOnce(f)) n++;
  return n;
}

export function sr(m: ModuleOut): number {
  let n = 0;
  for (const f of m.funcs) n += srFunction(f);
  return n;
}
