// select.ts — instruction selection: `typed` to `rv32` with tk.lower, one case per typed op. A case looks at its
// lowered arguments (rv32 values) to choose a tile: an `li` that fits 12 bits becomes an immediate, an `addi` under a
// load or store becomes its offset, a multiplication by 2^k a shift. What a tile leaves unused (the `li` it absorbed)
// is erased by tk.std.dce afterwards. Then `zeroLocals` makes the language's zero initialization explicit: a local
// other than a parameter that is live on entry gets `lset L, li 0` at the top of the entry block.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue, Module } from '@go-go-golems/compiler-toolkit';
import { Typed, metaOf, type TypedModule } from '../ir.ts';
import { Rv32, RDN, RTZ, RUP, clsOf } from './rv32.ts';
import { localLiveness } from './liveness.ts';

export const fits12 = (n: number): boolean => n >= -2048 && n <= 2047;
const log2 = (n: number): number => (n > 0 && (n & (n - 1)) === 0 ? 31 - Math.clz32(n) : -1);
const imm = (v: AnyValue): number | undefined => (v.kind === 'li' ? v.attrs.imm : undefined);
const small = (v: AnyValue): boolean => v.kind === 'li' && fits12(v.attrs.imm);

const INVERSE: Record<string, string> = {
  eq: 'ne', ne: 'eq', lt: 'ge', ge: 'lt', gt: 'le', le: 'gt', ltu: 'geu', geu: 'ltu', gtu: 'leu', leu: 'gtu',
};
const IMMEDIATE: Record<string, string> = { add: 'addi', and: 'andi', or: 'ori', xor: 'xori' };
const SHIFT: Record<string, [string, string]> = { shl: ['slli', 'sll'], shr: ['srai', 'sra'], shru: ['srli', 'srl'] };
const F_BINARY: Record<string, string> = {
  fadd: 'fadd.s',
  fsub: 'fsub.s',
  fmul: 'fmul.s',
  fdiv: 'fdiv.s',
  fmin: 'fmin.s',
  fmax: 'fmax.s',
  fcopysign: 'fsgnj.s',
};
const F_UNARY: Record<string, string> = {
  fsqrt: 'fsqrt.s',
  f2i: 'fcvt.w.s',
  f2u: 'fcvt.wu.s',
  i2f: 'fcvt.s.w',
  u2f: 'fcvt.s.wu',
  f2bits: 'fmv.x.w',
  bits2f: 'fmv.w.x',
};
const ROUND: Record<string, number> = { ffloor: RDN, fceil: RUP, ftrunc: RTZ };

/** an address and an offset: an `addi` under the access is folded into the offset when the sum fits 12 bits */
function address(b: any, p: AnyValue, offset: number): [AnyValue, number] {
  if (p.kind === 'addi' && !p.uses.length && fits12(p.attrs.imm + offset)) return [p.args[0], p.attrs.imm + offset];
  if (fits12(offset)) return [p, offset];
  return [b.add(p, b.li({ imm: offset })), 0];
}

const isF = (t: string | undefined) => t === 'f32';

/** the selection: a tk.lower from `typed` to `rv32` */
export function selection() {
  let lastRecord: AnyValue | null = null; // the latest record-result call lowered (its `result` leaves follow it)
  const sel: any = tk.lower(Typed as any, Rv32, 'select');
  sel
    .op('const', (v: AnyValue, b: any) => b.li({ imm: v.attrs.value }))
    .op('fconst', (v: AnyValue, b: any) => b['fmv.w.x'](b.li({ imm: v.attrs.bits })))
    .op('get', (v: AnyValue, b: any) => {
      const f = isF(metaOf(v.fn).locals[v.attrs.local].type);
      return b.lget(f ? { local: v.attrs.local, f } : { local: v.attrs.local });
    })
    .op('set', (v: AnyValue, b: any, [x]: AnyValue[]) => {
      const f = isF(metaOf(v.fn).locals[v.attrs.local].type);
      b.lset(x, f ? { local: v.attrs.local, f } : { local: v.attrs.local });
    })
    .op('eqz', (_: AnyValue, b: any, [x]: AnyValue[]) =>
      // eqz of a comparison is the inverse comparison
      x.kind === 'cmp' && !x.uses.length
        ? b.cmp(x.args[0], x.args[1], { cc: INVERSE[x.attrs.cc] })
        : b.cmp(x, b.li({ imm: 0 }), { cc: 'eq' }),
    );
  for (const op of ['add', 'and', 'or', 'xor'])
    sel.op(op, (_: AnyValue, b: any, [x, y]: AnyValue[]) =>
      small(y) ? b[IMMEDIATE[op]](x, { imm: imm(y) }) : small(x) ? b[IMMEDIATE[op]](y, { imm: imm(x) }) : b[op](x, y),
    );
  sel.op('sub', (_: AnyValue, b: any, [x, y]: AnyValue[]) =>
    y.kind === 'li' && fits12(-y.attrs.imm) ? b.addi(x, { imm: -y.attrs.imm }) : b.sub(x, y),
  );
  sel.op('mul', (_: AnyValue, b: any, [x, y]: AnyValue[]) => {
    const k = y.kind === 'li' ? log2(y.attrs.imm) : -1;
    if (k === 0) return x;
    return k > 0 ? b.slli(x, { imm: k }) : b.mul(x, y);
  });
  for (const op of Object.keys(SHIFT))
    sel.op(op, (_: AnyValue, b: any, [x, y]: AnyValue[]) =>
      y.kind === 'li' ? b[SHIFT[op][0]](x, { imm: y.attrs.imm & 31 }) : b[SHIFT[op][1]](x, y),
    );
  for (const op of ['div', 'rem', 'divu', 'remu']) sel.op(op, (_: AnyValue, b: any, [x, y]: AnyValue[]) => b[op](x, y));
  for (const cc of ['eq', 'ne', 'lt', 'gt', 'le', 'ge', 'ltu', 'geu', 'gtu', 'leu'])
    sel.op(cc, (_: AnyValue, b: any, [x, y]: AnyValue[]) => b.cmp(x, y, { cc }));
  for (const [op, m] of Object.entries(F_BINARY)) sel.op(op, (_: AnyValue, b: any, [x, y]: AnyValue[]) => b[m](x, y));
  sel
    .op('feq', (_: AnyValue, b: any, [x, y]: AnyValue[]) => b['feq.s'](x, y))
    .op('fne', (_: AnyValue, b: any, [x, y]: AnyValue[]) => b.xori(b['feq.s'](x, y), { imm: 1 }))
    .op('flt', (_: AnyValue, b: any, [x, y]: AnyValue[]) => b['flt.s'](x, y))
    .op('fle', (_: AnyValue, b: any, [x, y]: AnyValue[]) => b['fle.s'](x, y))
    .op('fgt', (_: AnyValue, b: any, [x, y]: AnyValue[]) => b['flt.s'](y, x))
    .op('fge', (_: AnyValue, b: any, [x, y]: AnyValue[]) => b['fle.s'](y, x))
    .op('fneg', (_: AnyValue, b: any, [x]: AnyValue[]) => b['fsgnjn.s'](x, x))
    .op('fabs', (_: AnyValue, b: any, [x]: AnyValue[]) => b['fsgnjx.s'](x, x));
  for (const [op, m] of Object.entries(F_UNARY)) sel.op(op, (_: AnyValue, b: any, [x]: AnyValue[]) => b[m](x));
  for (const [op, rm] of Object.entries(ROUND)) sel.op(op, (_: AnyValue, b: any, [x]: AnyValue[]) => b.fround(x, { rm }));
  for (const [op, m] of [
    ['load', 'lw'],
    ['fload', 'flw'],
    ['load16u', 'lhu'],
  ])
    sel.op(op, (v: AnyValue, b: any, [p]: AnyValue[]) => {
      const [base, off] = address(b, p, v.attrs.offset);
      return b[m](base, { off });
    });
  sel.op('store', (v: AnyValue, b: any, [p, x]: AnyValue[]) => {
    const [base, off] = address(b, p, v.attrs.offset);
    b[v.attrs.width === 16 ? 'sh' : clsOf(x) === 'f' ? 'fsw' : 'sw'](base, x, { off });
  });
  sel
    .op('call', (v: AnyValue, b: any, args: AnyValue[]) => {
      const callee = v.fn.module!.fn(v.attrs.callee);
      const sig = metaOf(callee).sig;
      if (sig.results) return (lastRecord = b.callr(...args, { callee: v.attrs.callee }));
      return b.call(...args, isF(sig.result) ? { callee: v.attrs.callee, f: true } : { callee: v.attrs.callee });
    })
    .op('result', (v: AnyValue, b: any) => {
      if (!lastRecord) throw new Error(`select: ${v.ref} (result ${v.attrs.leaf}) in ${v.fn.name} follows no record call`);
      return b.leaf(lastRecord, v.attrs.f ? { k: v.attrs.leaf, f: true } : { k: v.attrs.leaf });
    })
    .op('eval', () => undefined)
    .op('caddr', (_: AnyValue, b: any, [r, p]: AnyValue[]) => b.caddr(r, p))
    .op('aaddr', (v: AnyValue, b: any) => b.aaddr({ off: v.attrs.offset }))
    .op('zero', (v: AnyValue, b: any) => b.zero({ off: v.attrs.offset, bytes: v.attrs.bytes }))
    .op('tuple', (_: AnyValue, b: any, args: AnyValue[]) => b.tuple(...args))
    .op('jump', (v: AnyValue, b: any, _: unknown, bmap: Map<any, any>) => b.jump(bmap.get(v.targets![0]).to()))
    .op('br', (v: AnyValue, b: any, [c]: AnyValue[], bmap: Map<any, any>) =>
      b.br(c, bmap.get(v.targets![0]).to(), bmap.get(v.targets![1]).to()),
    )
    .op('ret', (_: AnyValue, b: any, [x]: AnyValue[]) => b.ret(x))
    .op('trap', (_: AnyValue, b: any) => b.trap());
  return {
    run(mod: TypedModule): Module<any> {
      const out = sel.run(mod);
      for (const f of out.fns) {
        const src = mod.fn(f.name);
        f.meta.sig = metaOf(src).sig;
        f.meta.locals = metaOf(src).locals;
      }
      out.meta.program = mod.meta.program;
      out.apply(tk.std.dce);
      for (const f of out.fns) zeroLocals(f);
      return out;
    },
  };
}
/** `lset L, li 0` at the top of the entry for each non-parameter local that is live on entry */
export function zeroLocals(f: any): void {
  const live = localLiveness(f);
  const nparams = (f.meta.sig.params as string[]).length;
  const need = [...live.in(f.entry)].filter(L => L >= nparams).sort((a, b) => a - b);
  if (!need.length) return;
  const first = f.entry.values()[0];
  const b = f.builder(first ?? f.entry);
  for (const L of need) {
    const isf = f.meta.locals[L].type === 'f32';
    const z = b.li({ imm: 0 });
    b.lset(isf ? b['fmv.w.x'](z) : z, isf ? { local: L, f: true } : { local: L });
  }
}
