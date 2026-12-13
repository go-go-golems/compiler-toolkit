// x64/fold.ts — loads folded into the arithmetic that uses them, a pass on the machine IR after selection:
// `movsd xmm1, [r15 + a]; addsd xmm0, xmm1` becomes `addsd xmm0, [r15 + a]` (fopm), and the integer ALU likewise
// (alum: add sub and or xor imul; an add of two registers, selected as a lea, too). One instruction and one register
// fewer.
//
// The load moves down to its user, so the user must be its only use, in the same block, and nothing between them may
// be reordered observably with it: only pure ops, other memory reads (if either traps, it is the same trap, and
// nothing between them has happened that could be seen), conversions that cannot trap, and bounds checks (a check
// guards its own access; the moved load's check stays before it). A store, a call, a division or a truncation to an
// integer (they trap differently) stops it. Only the right operand of sub and div folds; either operand of the others.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block } from '@go-go-golems/compiler-toolkit';
import { OPS } from './ir.ts';

type V = AnyValue;

const FOLDS: Record<string, { ops: ReadonlySet<string>; load: Record<number, string>; to: string }> = {
  fop: { ops: new Set(['add', 'sub', 'mul', 'div']), load: { 32: 'f32', 64: 'f64' }, to: 'fopm' },
  alu: { ops: new Set(['add', 'sub', 'and', 'or', 'xor', 'imul']), load: { 32: 'i32', 64: 'i64' }, to: 'alum' },
};
const COMMUTES: ReadonlySet<string> = new Set(['add', 'mul', 'and', 'or', 'xor', 'imul']);
/** ops with an effect that a load may move past */
const READS: ReadonlySet<string> = new Set(['load', 'fopm', 'alum', 'gget', 'memcheck', 'memchecks', 'inbounds', 'vload', 'vresload']);
/** a conversion that cannot trap (only the non-saturating truncations to integers do) */
const safeCvt = (v: V): boolean => v.kind === 'cvt' && !/^i(32|64)\.trunc_f/.test(v.attrs.o);
const passable = (v: V): boolean => !OPS[v.kind]?.effect || READS.has(v.kind) || safeCvt(v);

export const foldLoads = tk
  .pass('fold-loads')
  .doc({ summary: 'a load used only by the next arithmetic on it, with nothing observable between, becomes its memory operand' })
  .run(fn => {
    for (const blk of fn.blocks as Block<any>[]) {
      const vals = blk.values() as V[];
      const pos = new Map(vals.map((v, i) => [v, i]));
      for (const u of vals) {
        // an add of two registers is a lea (three operands); with a load it becomes add r, [m]
        const o = u.kind === 'lea' && u.attrs.scale === 1 && u.attrs.disp === 0 ? 'add' : u.attrs.o;
        const f = FOLDS[u.kind === 'lea' ? 'alu' : u.kind];
        if (!f || !f.ops.has(o) || (u.kind === 'lea' && o !== 'add')) continue;
        for (const k of COMMUTES.has(o) ? [1, 0] : [1]) {
          const l = u.args[k] as V;
          if (l.kind !== 'load' || l.uses.length !== 1 || l.block !== blk || l.attrs.ty !== f.load[u.attrs.w]) continue;
          if (!vals.slice(pos.get(l)! + 1, pos.get(u)!).every(passable)) continue;
          const b = fn.builder(u) as unknown as AnyBuilder;
          const n = (b as any)[f.to](u.args[1 - k], l.args[0], { w: u.attrs.w, o, disp: l.attrs.disp, scale: l.attrs.scale });
          u.replaceUses(n);
          u.erase();
          l.erase();
          break;
        }
      }
    }
  });
