// rv32/natbase.ts — a loop's accesses at base + index, with the base invariant, through a native base made before the
// loop (CTK-007 R5). On the RV32 machine IR, after selection, before nataddr.ts.
//
// An access whose bounds check is gone (proved, or hoisted out of a versioned loop) still pays two adds when its
// address is a sum: crc32's `table[(crc ^ b) & 0xff]` is `slli; add x, i, table; add t6, s11, x; lw`, and its `p[i]`
// `add x, i, p; add t6, s11, x; lbu`. When the base (`table`, `p`) is defined outside the loop, s11 + base is made once,
// in the loop's preheader, and the access becomes `add x', nbase, i; lw 0(x')`: one add per access in the loop instead
// of two.
//
// Only in a loop without calls and memory.grow (`call`, `calli`, `callr`, `reloadmem`): s11 then keeps its value from the
// preheader through every iteration. Only an address used by nothing but the loop's accesses (not by a check, not as a
// stored value): the wasm address itself disappears. Exact: s11 + u32(i + b) and (s11 + b) + i are the same address
// modulo 2^32. Loops are taken outermost first, so a base defined outside a nest is made before the whole nest.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block, Fn } from '@go-go-golems/compiler-toolkit';

type V = AnyValue;
type AnyBlock = Block<any>;
interface EdgeOf {
  block: AnyBlock;
  args: V[];
}

const MOVES_BASE: ReadonlySet<string> = new Set(['call', 'calli', 'callr', 'reloadmem']);
const fits12 = (k: number): boolean => k >= -2048 && k <= 2047;

/** a block that runs just before the loop's header on entry, made on the entry edge if the loop has none */
export function preheader(fn: Fn<any>, header: AnyBlock, body: Set<AnyBlock>, given: AnyBlock | null): AnyBlock | null {
  if (given) return given;
  const outside = (header.preds as AnyBlock[]).filter(p => !body.has(p));
  if (outside.length !== 1) return null;
  const P = outside[0]!;
  const t = P.terminator as V | null;
  if (!t || !t.targets) return null;
  const ks = (t.targets as AnyBlock[]).flatMap((s, k) => (s === header ? [k] : []));
  if (ks.length !== 1) return null;
  const e = (t.edges as EdgeOf[])[ks[0]!]!;
  const mid = fn.addBlock(`${P.name}.${header.name}`, { after: P });
  (fn.builder(mid) as unknown as AnyBuilder).jump(header.to(...e.args));
  t.setEdge(ks[0]!, mid.to());
  return mid;
}

/** Route fn's loop accesses at invariant base + index through a native base; returns the number of addresses rewritten. */
export function hoistNativeBases(fn: Fn<any>): number {
  let n = 0;
  const all = tk.std.loops(fn).all;
  for (const L of [...all].reverse()) {
    const blocks = L.body as AnyBlock[];
    const body = new Set(blocks);
    if (blocks.some(b => (b.values() as V[]).some(v => MOVES_BASE.has(v.kind)))) continue;
    const inLoop = (v: V) => !!v.block && body.has(v.block as AnyBlock);
    let pre: AnyBlock | null | undefined;
    const bases = new Map<V, V>();
    for (const b of blocks)
      for (const x of [...(b.values() as V[])]) {
        if (x.kind !== 'alu' || x.attrs.o !== 'add' || tk.regs.has(x)) continue;
        const uses = x.uses as V[];
        const access = (u: V) =>
          (u.kind === 'load' || u.kind === 'storez' || (u.kind === 'store' && u.args[1] !== x)) && u.args[0] === x && inLoop(u) && fits12(u.attrs.off);
        if (!uses.length || !uses.every(access)) continue;
        const k = !inLoop(x.args[1] as V) ? 1 : !inLoop(x.args[0] as V) ? 0 : -1;
        if (k < 0) continue;
        if (pre === undefined) pre = preheader(fn, L.header as AnyBlock, body, L.preheader as AnyBlock | null);
        if (!pre) break;
        const base = x.args[k] as V;
        const idx = x.args[1 - k] as V;
        let nb = bases.get(base);
        if (!nb) {
          nb = (fn.builder(pre.terminator as V) as unknown as AnyBuilder).nat(base) as V;
          bases.set(base, nb);
        }
        const xn = (fn.builder(x) as unknown as AnyBuilder).alu(nb, idx, { o: 'add' }) as V;
        for (const u of [...new Set(uses)]) {
          const ub = fn.builder(u) as unknown as AnyBuilder;
          const attrs = { ty: u.attrs.ty, off: u.attrs.off };
          const r = u.kind === 'load' ? ub.loadn(xn, attrs) : u.kind === 'store' ? ub.storen(xn, u.args[1], attrs) : ub.storezn(xn, attrs);
          if (u.kind === 'load') {
            const reg = tk.regs.get(u);
            if (reg !== undefined) tk.regs.set(r, reg);
            u.replaceUses(r);
          }
          u.erase();
        }
        x.erase();
        n++;
      }
  }
  return n;
}

export const nativeBases = tk
  .pass('rv32-native-bases')
  .doc({ summary: "a call-free loop's accesses at invariant base + index go through s11 + base, made before the loop" })
  .run(fn => void hoistNativeBases(fn as Fn<any>));
