// opt/idiom.ts — loops that fill memory become memory.fill (CTK-015 phase 4b; LLVM's LoopIdiomRecognize for memset):
// the sieve kernel's `for (i = 0; i < limit; i++) flags[i] = 1` stored one byte per iteration, where clang calls
// memset (the backends lower memory.fill to the runtime's memset).
//
// A loop qualifies when (memoryUB only: memory.fill checks its whole range before it writes, the loop would store up to
// the first byte out of bounds; with out-of-bounds accesses UB the difference is not observable):
//   - it is one block H, its own latch, entered from a preheader that jumps to it with a start value a;
//   - H's one parameter i steps by 1: i1 = i + 1, and H ends in `br (i1 <u n) or (i1 <s n), H(i1), X(args)` with n
//     and the exit's arguments defined outside the loop;
//   - H's only effect is one store of a value v defined outside the loop (or a constant) at ptr.add(base, i·w) (+ the
//     store's offset), base defined outside the loop (or a global.addr), w the store's width: 1 for i32.store8 (any v,
//     its low byte), or 2, 4 or 8 for a constant whose bytes are all equal (memset's value);
//   - nothing outside H uses H's values.
// The loop stores w·(end − a) bytes from base + a·w + offset, end = (a + 1 < n ? n : a + 1) (the body runs once before
// the test, in the compare's signedness); the arithmetic wraps as the loop's own addresses do. The preheader then makes
// the fill and jumps to the exit; the loop is unreachable and goes.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, Loop } from '@go-go-golems/compiler-toolkit';
import { ensurePreheaders } from './licm.ts';
import { attrsOf, copyValue, edgesOf, i32Of, i64Of, isConst, removeUnreachable } from './util.ts';
import type { AnyBlock, AnyFn, OptOptions, V } from './util.ts';

const WIDTH: Record<string, number> = { 'i32.store8': 1, 'i64.store8': 1, 'i32.store16': 2, 'i64.store16': 2, 'i32.store': 4, 'i64.store32': 4, 'i64.store': 8 };

/** the byte every byte of constant c of `w` bytes is, or null */
function splat(c: V, w: number): number | null {
  const v = i32Of(c) !== null ? BigInt(i32Of(c)!) : i64Of(c);
  if (v === null) return null;
  const b = Number(v & 0xffn);
  for (let k = 1; k < w; k++) if (Number((v >> BigInt(8 * k)) & 0xffn) !== b) return null;
  return b;
}

/** turn fn's qualifying fill loops into memory.fill (see the header); the number turned */
export function idiomFunction(fn: AnyFn, opts: OptOptions = {}): number {
  if (!opts.memoryUB || fn.entry.preds.length) return 0;
  ensurePreheaders(fn);
  const loops = (fn.get(tk.std.loops) as { innermostFirst(): Loop<AnyBlock>[] }).innermostFirst();
  let n = 0;
  for (const L of loops) if (fillLoop(fn, L)) n++;
  if (n) removeUnreachable(fn);
  return n;
}

function fillLoop(fn: AnyFn, L: Loop<AnyBlock>): boolean {
  if (L.body.length !== 1) return false;
  const H = L.header;
  const P = L.preheader;
  if (!P || (P.terminator as V).kind !== 'jump' || H.params.length !== 1) return false;
  const i = H.params[0] as V;
  const t = H.terminator as V;
  if (t.kind !== 'br') return false;
  const [back, out] = edgesOf(t);
  if (back!.block !== H || out!.block === H) return false;
  const inLoop = (v: V) => v.block === H;
  if (out!.args.some(inLoop)) return false;
  const cmp = t.args[0] as V;
  if (!inLoop(cmp) || (cmp.kind !== 'i32.lt_u' && cmp.kind !== 'i32.lt_s')) return false;
  const [i1, limit] = cmp.args as V[];
  if (back!.args[0] !== i1 || inLoop(limit!)) return false;
  if (i1!.kind !== 'i32.add' || i1!.args[0] !== i || i32Of(i1!.args[1] as V) !== 1) return false;
  // the one effect: the store, and nothing used outside H
  const stores = (H.values() as V[]).filter(v => v.spec.effect && v !== t);
  if (stores.length !== 1) return false;
  const st = stores[0]!;
  const w = WIDTH[st.kind];
  if (w === undefined || st.attrs.volatile) return false;
  for (const v of H.values() as V[]) if ((v.uses as V[]).some(u => !inLoop(u))) return false;
  // a value of the preheader for x: x itself from outside, a copy of a constant or a global.addr
  const outside = (x: V): boolean => !inLoop(x) || isConst(x) || x.kind === 'global.addr';
  const val = st.args[1] as V;
  if (!outside(val)) return false;
  let byte: V | number = val;
  if (w > 1) {
    const s = isConst(val) ? splat(val, w) : null;
    if (s === null) return false;
    byte = s;
  }
  // the address: ptr.add(base, i·w)
  const at = st.args[0] as V;
  if (at.kind !== 'ptr.add' || !outside(at.args[0] as V)) return false;
  const idx = at.args[1] as V;
  const scaled = w === 1 ? idx === i : idx.kind === 'i32.shl' && idx.args[0] === i && i32Of(idx.args[1] as V) === Math.log2(w);
  if (!scaled) return false;

  const pj = P.terminator as V;
  const a = edgesOf(pj)[0]!.args[0] as V;
  const b = fn.builder(pj) as unknown as AnyBuilder;
  const here = (x: V): V => (inLoop(x) ? copyValue(b, x, y => y, attrsOf(x)) : x);
  const one = b['i32.const'](1);
  const a1 = b['i32.add'](a, one);
  const end = b.select(limit, a1, b[cmp.kind](a1, limit));
  let count = b['i32.sub'](end, a);
  let start = a;
  if (w > 1) {
    const sh = b['i32.const'](Math.log2(w));
    count = b['i32.shl'](count, sh);
    start = b['i32.shl'](a, sh);
  }
  let dst = b['ptr.add'](here(at.args[0] as V), start);
  const off = (st.attrs.offset as number | undefined) ?? 0;
  if (off) dst = b['ptr.add'](dst, b['i32.const'](off));
  let fillWith: V;
  if (typeof byte === 'number') fillWith = b['i32.const'](byte);
  else {
    const x = here(byte);
    fillWith = x.type === 'i64' ? b['i32.wrap_i64'](x) : x;
  }
  b['memory.fill'](dst, fillWith, count);
  b.jump(out!.block.to(...out!.args));
  pj.erase();
  return true;
}
