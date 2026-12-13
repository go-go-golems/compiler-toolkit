// rv32/nataddr.ts — native addresses as machine values: accesses through the same Wasm address register share one
// `add rN, s11, x` (CTK-007 R5). On the RV32 machine IR, after selection, before scheduling.
//
// The emitter computes every access's native address in t6 (`add t6, s11, x; lw rd, off(t6)`), so a load and a store
// of one address (a swap, a read-modify-write), or accesses of one base at several folded offsets (a node's fields,
// an unrolled loop's elements), each pay the add. Here, when two or more accesses use the same address register x
// with an immediate offset, a `nat` value (s11 + x) is made before the first of them and the accesses become
// `loadn`/`storen`/`storezn` through it.
//
// s11 changes only where compiled code reloads it: after memory.grow (`reloadmem`) and after calls (a call through a
// function object reloads it; a direct call can reach a memory.grow, which leaves the new base in s11). So no `nat`
// serves an access across a call or reloadmem: accesses after one get a new `nat`. Helper and runtime calls other than
// memory.grow preserve s11 (callee-saved in ilp32f), but they are `call` values too and end the group as well, which
// costs at most an add. Exact: the add computes the address the emitter would have computed for each access.
//
// The groups span blocks (R5, second version): an access in a block that the group's first access dominates joins it
// when no call or reloadmem lies on a path between them, e.g. a loop's last load of v[i] and the store to v[i] after
// the loop (quicksort's swap), or the load and the store of v[j] in the header and the latch of the insertion sort.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block, Fn } from '@go-go-golems/compiler-toolkit';

type V = AnyValue;
type AnyBlock = Block<any>;

/** values after which s11 may hold another base */
const MOVES_BASE: ReadonlySet<string> = new Set(['call', 'calli', 'callr', 'reloadmem']);
const ACCESS: Record<string, string> = { load: 'loadn', store: 'storen', storez: 'storezn' };
const fits12 = (k: number): boolean => k >= -2048 && k <= 2047;

/** a group of accesses through one address register x that one `nat` (made before the first) serves */
interface Group {
  x: V;
  members: V[];
}

/**
 * Rewrite the accesses of fn that share an address register; returns the number of nat values made.
 *
 * Accesses are taken in reverse postorder. An access joins an earlier group of its register when the group's first
 * access dominates it and s11 cannot change between them: no `call`, `calli`, `callr` or `reloadmem` after the first
 * access in its block, before the access in its own block, or in a block on a path from the one to the other (the
 * whole of the access's block when such a path runs through it again). Otherwise it starts a group. Groups of two or
 * more get a `nat`; a single access keeps the t6 form (no register).
 */
export function shareNativeAddresses(fn: Fn<any>): number {
  const blocks = fn.blocks as AnyBlock[];
  const at = new Map<V, number>();
  const movesIn = new Map<AnyBlock, number[]>();
  for (const b of blocks) {
    const vs = b.values() as V[];
    vs.forEach((v, i) => at.set(v, i));
    movesIn.set(b, vs.flatMap((v, i) => (MOVES_BASE.has(v.kind) ? [i] : [])));
  }
  const movesBetween = (b: AnyBlock, from: number, to: number) => movesIn.get(b)!.some(i => i > from && i < to);
  const dom = tk.std.dominators(fn);
  /**
   * The blocks that a call or reloadmem can reach, starting after A: those reached by one edge or more from a block
   * that has one and that A reaches without passing through A again, by paths that do not pass through A either. An
   * access in B (dominated by A) has such a block between it and A, or is in one that is on a cycle through such a
   * path, exactly when B is among them. Computed once per A (it used to be a search from A and one back from B for
   * every pair of accesses, which took minutes on functions of thousands of blocks).
   */
  const tainted = new Map<AnyBlock, Set<AnyBlock>>();
  const taintedAfter = (A: AnyBlock): Set<AnyBlock> => {
    const known = tainted.get(A);
    if (known) return known;
    const fwd = new Set<AnyBlock>();
    const work = [...(A.succs as AnyBlock[])];
    while (work.length) {
      const b = work.pop()!;
      if (b === A || fwd.has(b)) continue;
      fwd.add(b);
      work.push(...(b.succs as AnyBlock[]));
    }
    const t = new Set<AnyBlock>();
    for (const c of fwd) if (movesIn.get(c)!.length) work.push(...(c.succs as AnyBlock[]));
    while (work.length) {
      const b = work.pop()!;
      if (b === A || t.has(b)) continue;
      t.add(b);
      work.push(...(b.succs as AnyBlock[]));
    }
    tainted.set(A, t);
    return t;
  };
  const serves = (first: V, v: V): boolean => {
    const A = first.block as AnyBlock;
    const B = v.block as AnyBlock;
    if (A === B) return !movesBetween(A, at.get(first)!, at.get(v)!);
    if (!dom.dominates(A, B)) return false;
    if (movesBetween(A, at.get(first)!, Infinity) || movesBetween(B, -1, at.get(v)!)) return false;
    return !taintedAfter(A).has(B);
  };
  const groups = new Map<V, Group[]>();
  const all: Group[] = [];
  for (const b of tk.std.depthFirst(fn).rpo as AnyBlock[])
    for (const v of b.values() as V[]) {
      if (!ACCESS[v.kind] || !fits12(v.attrs.off)) continue;
      const x = v.args[0] as V;
      const gs = groups.get(x) ?? [];
      groups.set(x, gs);
      const g = [...gs].reverse().find(g => serves(g.members[0]!, v));
      if (g) g.members.push(v);
      else {
        const n: Group = { x, members: [v] };
        gs.push(n);
        all.push(n);
      }
    }
  let made = 0;
  for (const { members } of all) {
    if (members.length < 2) continue;
    // the address register as it is now, not as the group recorded it: when it is a load that belongs to a group
    // rewritten before (a pointer loaded through a shared address, then accessed through), that load was replaced by
    // its loadn and erased
    const nat = (fn.builder(members[0]!) as unknown as AnyBuilder).nat(members[0]!.args[0] as V);
    for (const m of members) {
      const b = fn.builder(m) as unknown as AnyBuilder;
      const attrs = { ty: m.attrs.ty, off: m.attrs.off };
      const r = m.kind === 'load' ? b.loadn(nat, attrs) : m.kind === 'store' ? b.storen(nat, m.args[1], attrs) : b.storezn(nat, attrs);
      if (m.kind === 'load') {
        const reg = tk.regs.get(m);
        if (reg !== undefined) tk.regs.set(r, reg);
        m.replaceUses(r);
      }
      m.erase();
    }
    made++;
  }
  return made;
}

export const nativeAddresses = tk
  .pass('rv32-native-addresses')
  .doc({ summary: 'accesses of one block through one address register share s11 + x' })
  .run(fn => void shareNativeAddresses(fn as Fn<any>));
