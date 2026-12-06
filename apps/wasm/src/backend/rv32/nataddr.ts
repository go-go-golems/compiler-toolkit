// rv32/nataddr.ts — native addresses as machine values: accesses of one block through the same Wasm address register
// share one `add rN, s11, x` (CTK-007 R5). On the RV32 machine IR, after selection, before scheduling.
//
// The emitter computes every access's native address in t6 (`add t6, s11, x; lw rd, off(t6)`), so a load and a store
// of one address (a swap, a read-modify-write), or accesses of one base at several folded offsets (a node's fields,
// an unrolled loop's elements), each pay the add. Here, when two or more accesses of a block use the same address
// register x with an immediate offset, a `nat` value (s11 + x) is made before the first of them and the accesses
// become `loadn`/`storen`/`storezn` through it.
//
// s11 changes only where compiled code reloads it: after memory.grow (`reloadmem`) and after calls (a call through a
// function object reloads it; a direct call can reach a memory.grow, which leaves the new base in s11). So a group
// ends at every call and reloadmem: accesses after one get a new `nat`. Helper and runtime calls other than
// memory.grow preserve s11 (callee-saved in ilp32f), but they are `call` values too and end the group as well, which
// costs at most an add. Exact: the add computes the address the emitter would have computed for each access.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Fn } from '@go-go-golems/compiler-toolkit';

type V = AnyValue;

/** values after which s11 may hold another base */
const MOVES_BASE: ReadonlySet<string> = new Set(['call', 'calli', 'callr', 'reloadmem']);
const ACCESS: Record<string, string> = { load: 'loadn', store: 'storen', storez: 'storezn' };
const fits12 = (k: number): boolean => k >= -2048 && k <= 2047;

/** Rewrite the accesses of fn's blocks that share an address register; returns the number of nat values made. */
export function shareNativeAddresses(fn: Fn<any>): number {
  let made = 0;
  for (const blk of fn.blocks) {
    let groups = new Map<V, V[]>();
    const flush = () => {
      for (const [x, members] of groups) {
        if (members.length < 2) continue;
        const nat = (fn.builder(members[0]) as unknown as AnyBuilder).nat(x);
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
      groups = new Map();
    };
    for (const v of blk.values() as V[]) {
      if (MOVES_BASE.has(v.kind)) {
        flush();
        continue;
      }
      if (!ACCESS[v.kind] || !fits12(v.attrs.off)) continue;
      const x = v.args[0] as V;
      const g = groups.get(x);
      if (g) g.push(v);
      else groups.set(x, [v]);
    }
    flush();
  }
  return made;
}

export const nativeAddresses = tk
  .pass('rv32-native-addresses')
  .about('accesses of one block through one address register share s11 + x')
  .run(fn => void shareNativeAddresses(fn as Fn<any>));
