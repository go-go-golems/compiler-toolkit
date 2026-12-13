// rv32/nativ.ts — a call-free loop's address induction value carried as a native address (CTK-007 R5). On the RV32
// machine IR, after natbase.ts, before nataddr.ts.
//
// fannkuch's flip loop walks perm[] up from a constant address: `bgeu t4, s10; add s2, s11, t4; lw; ...; addi t4, 4`.
// Carried as q = s11 + x instead, the loop drops the add: `bgeu q, lim; lw 0(q); ...; addi q, 4`, with lim = s11 + s10
// made before the loop. A header parameter x qualifies when
//   - the loop has no call, calli, callr or reloadmem (s11 and s10 keep their values);
//   - every back edge passes x + s for one constant s, and that value has no other use;
//   - x's other uses are the loop's accesses (as the address, 12-bit offset) and at most one memcheck, in the header.
// The start value becomes s11 + x0 on the entry edge (`natk` for a constant, `nat` otherwise), the accesses go through
// q (loadn, storen, storezn), and the memcheck becomes `memcheckn`: `bgeu q, lim` when s > 0, `bltu q, s11` when
// s < 0, the exact test of q - s11 out of line.
//
// The fast test on q is memcheck's fast test on x as long as s11 + x does not wrap around 2^32: a checked x keeps its
// items' c = 0 and K <= 8, and the start x0 must be a constant with x0 + K within the declared minimum. Then x0 is in
// bounds; each later x is the previous one, which passed its check (fast: x < s10; or exact: x + K <= memsize), plus s.
// Going up, x stays below memsize + 2048, far from wrapping (s11 + memsize is at most 0xff000000 on the emulator,
// 0x4c000000 on the P4), and q >= lim exactly when x >= s10. Going down, x stays at or below x0 (in bounds) until it
// passes 0, which wraps x to the top of the address space (out of bounds) and q below s11: `bltu q, s11` catches
// exactly that. The out-of-line test decides every case the fast test sends to it, so traps are memcheck's. Without
// a check in the loop the start may be any value: the address arithmetic is the same modulo 2^32.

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
const isAccess = (u: V, x: V): boolean =>
  (u.kind === 'load' || u.kind === 'storez' || (u.kind === 'store' && u.args[1] !== x)) && u.args[0] === x && fits12(u.attrs.off);

/** Carry fn's qualifying address induction values as native addresses; returns the number converted. */
export function nativeInductions(fn: Fn<any>): number {
  const all = tk.std.loops(fn).all;
  const callFree = (blocks: AnyBlock[]) => blocks.every(b => !(b.values() as V[]).some(v => MOVES_BASE.has(v.kind)));
  const lims = new Map<AnyBlock, V>();
  let n = 0;
  for (const L of all) {
    const blocks = L.body as AnyBlock[];
    if (!callFree(blocks)) continue;
    const body = new Set(blocks);
    const H = L.header as AnyBlock;
    const ins: { t: V; k: number; inside: boolean }[] = [];
    for (const b of fn.blocks as AnyBlock[]) {
      const t = b.terminator as V | null;
      if (t?.targets) (t.targets as AnyBlock[]).forEach((s, k) => s === H && ins.push({ t, k, inside: body.has(b) }));
    }
    const entries = ins.filter(e => !e.inside);
    const backs = ins.filter(e => e.inside);
    if (entries.length !== 1 || !backs.length) continue;
    const e0 = entries[0]!;
    const params = (H.values() as V[]).filter(v => v.kind === 'arg');
    params.forEach((x, i) => {
      // the back edges pass x + s, one s for all, used nowhere else
      const steps = backs.map(e => (e.t.edges as EdgeOf[])[e.k]!.args[i]!);
      const s = steps[0]!.kind === 'alui' && steps[0]!.attrs.o === 'addi' ? (steps[0]!.attrs.imm as number) : 0;
      if (!s || steps.some(v => v.kind !== 'alui' || v.attrs.o !== 'addi' || v.args[0] !== x || v.attrs.imm !== s)) return;
      for (const v of new Set(steps))
        for (const u of v.uses as V[]) {
          if (!u.op.terminator || !body.has(u.block as AnyBlock) || (u.args as V[]).slice(0, (u.own as V[]).length).includes(v)) return;
          for (const [k, e] of (u.edges as EdgeOf[]).entries())
            if (e.args.some((a, j) => a === v && (e.block !== H || j !== i || !backs.some(b => b.t === u && b.k === k)))) return;
        }
      // x's uses: the loop's accesses, at most one memcheck in the header, the steps
      let check: V | null = null;
      for (const u of new Set(x.uses as V[])) {
        if (steps.includes(u)) continue;
        if (isAccess(u, x) && body.has(u.block as AnyBlock)) continue;
        if (u.kind === 'memcheck' && u.args[0] === x && u.block === H && !check) {
          check = u;
          continue;
        }
        return;
      }
      const x0 = (e0.t.edges as EdgeOf[])[e0.k]!.args[i]!;
      let K = 0;
      if (check) {
        const items = check.attrs.items as [number, number][];
        K = Math.max(...items.map(([, e]) => e));
        if (items.some(([c]) => c !== 0) || K > 8) return;
        if (x0.kind !== 'li' || x0.attrs.value < 0 || x0.attrs.value + K > check.attrs.min) return;
      }
      // the start: s11 + x0 on the entry edge
      const P = e0.t.block as AnyBlock;
      const pb = fn.builder(e0.t) as unknown as AnyBuilder;
      const q0 = (x0.kind === 'li' ? pb.natk({ k: x0.attrs.value }) : pb.nat(x0)) as V;
      const args = [...(e0.t.edges as EdgeOf[])[e0.k]!.args];
      args[i] = q0;
      e0.t.setEdge(e0.k, H.to(...args));
      if (x0.kind === 'li' && !(x0.uses as V[]).length) x0.erase();
      // the check
      if (check) {
        const cb = fn.builder(check) as unknown as AnyBuilder;
        if (s > 0) {
          // lim = s11 + s10 before the outermost call-free loop around this one with a single entry edge (else at P)
          let at = P;
          for (const M of all)
            if (M !== L && (M.body as AnyBlock[]).includes(H) && callFree(M.body as AnyBlock[])) {
              const outs = ((M.header as AnyBlock).preds as AnyBlock[]).filter(p => !(M.body as AnyBlock[]).includes(p));
              if (outs.length === 1) at = outs[0]!;
            }
          let lim = lims.get(at);
          if (!lim) {
            lim = (fn.builder(at.terminator as V) as unknown as AnyBuilder).natlim() as V;
            lims.set(at, lim);
          }
          cb.memcheckn(x, lim, { items: check.attrs.items, up: 1 });
        } else cb.memcheckn(x, { items: check.attrs.items, up: 0 });
        check.erase();
      }
      // the accesses
      for (const u of [...new Set(x.uses as V[])]) {
        if (!isAccess(u, x)) continue;
        const ub = fn.builder(u) as unknown as AnyBuilder;
        const attrs = { ty: u.attrs.ty, off: u.attrs.off };
        const r = u.kind === 'load' ? ub.loadn(x, attrs) : u.kind === 'store' ? ub.storen(x, u.args[1], attrs) : ub.storezn(x, attrs);
        if (u.kind === 'load') {
          const reg = tk.regs.get(u);
          if (reg !== undefined) tk.regs.set(r, reg);
          u.replaceUses(r);
        }
        u.erase();
      }
      n++;
    });
  }
  return n;
}

export const nativeIvs = tk
  .pass('rv32-native-ivs')
  .doc({ summary: "a call-free loop's address induction value carried as a native address" })
  .run(fn => void nativeInductions(fn as Fn<any>));
