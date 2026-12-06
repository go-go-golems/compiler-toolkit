// opt.ts — the tree optimizations, as toolkit passes over each function's tree: constant folding (`fold`, which
// evaluates an op whose operands are constants with the op's own eval, that is apps/wasm's semantics) and a rule set
// of peepholes (`peep`: identities, address arithmetic folded into a load's or store's offset, inverted comparisons,
// multiplications by powers of two). The toolkit's std.fold assumes one constant op with one attribute; wasm has four
// typed constants, so the fold here is a small .each pass instead (README: where the toolkit did not fit).

import { tk } from '@go-go-golems/compiler-toolkit';
import { LOADS, STORES } from '@go-go-golems/ctk-wasm';
import type { ModuleOut } from './codegen.ts';
import { W, constOf, isConst, resultType } from './wir.ts';
import type { Node } from './wir.ts';

const constVal = (v: Node): unknown => {
  const a = v.attrs as Record<string, unknown>;
  return v.kind === 'i32.const' || v.kind === 'i64.const' ? a.value : a.bits;
};
const norm = (t: string, r: unknown): unknown =>
  t === 'i32' ? (r as number) | 0 : t === 'i64' ? BigInt.asIntN(64, r as bigint) : t === 'f32' ? (r as number) >>> 0 : BigInt.asUintN(64, r as bigint);

/** fold: an op whose operands are all constants becomes the constant it computes (unless it traps) */
export const fold = tk
  .pass('fold')
  .about('evaluate ops whose operands are constants, with apps/wasm semantics')
  .each((v: Node) => {
    const ev = v.op.spec.eval as ((args: unknown[], attrs: unknown) => unknown) | undefined;
    if (!ev || !v.args.length || !v.args.every(isConst)) return;
    const rt = resultType(v.kind);
    if (!rt) return;
    let r: unknown;
    try {
      r = ev(v.args.map(constVal), v.attrs);
    } catch {
      return; // it traps: leave it for run time
    }
    const { op, attr } = constOf(rt);
    v.replaceWith((b: any) => b[op]({ [attr]: norm(rt, r) }));
  });

const pure = (v: Node): boolean => v.pure && v.args.every(pure);
const i32c = (v: Node, c?: number): boolean => v.kind === 'i32.const' && (c === undefined || (v.attrs as { value: number }).value === c);
const INVERT: Record<string, string> = {
  'i32.eq': 'i32.ne', 'i32.ne': 'i32.eq', 'i32.lt_s': 'i32.ge_s', 'i32.ge_s': 'i32.lt_s', 'i32.gt_s': 'i32.le_s', 'i32.le_s': 'i32.gt_s',
  'i32.lt_u': 'i32.ge_u', 'i32.ge_u': 'i32.lt_u', 'i32.gt_u': 'i32.le_u', 'i32.le_u': 'i32.gt_u',
  'i64.eq': 'i64.ne', 'i64.ne': 'i64.eq', 'i64.lt_s': 'i64.ge_s', 'i64.ge_s': 'i64.lt_s', 'i64.gt_s': 'i64.le_s', 'i64.le_s': 'i64.gt_s',
  'i64.lt_u': 'i64.ge_u', 'i64.ge_u': 'i64.lt_u', 'i64.gt_u': 'i64.le_u', 'i64.le_u': 'i64.gt_u',
};

export const peepRules = tk.rules('peep', W as any);
peepRules
  .rule('add-zero')
  .match('i32.add(x, i32.const 0)')
  .to(({ x }: any) => x)
  .rule('sub-zero')
  .match('i32.sub(x, i32.const 0)')
  .to(({ x }: any) => x)
  .rule('or-zero')
  .match('i32.or(x, i32.const 0)')
  .to(({ x }: any) => x)
  .rule('mul-one')
  .match('i32.mul(x, i32.const 1)')
  .to(({ x }: any) => x)
  .rule('add-add')
  // (x + a) + b = x + (a + b), in wrapping arithmetic
  .match('i32.add(i32.add(x, i32.const a), i32.const b)')
  .to(({ x, a, b: c }: any, b: any) => b['i32.add'](x, b['i32.const']((a + c) | 0)))
  .rule('mul-pow2')
  .match('i32.mul(x, i32.const c)')
  .when(({ c }: any) => c > 1 && (c & (c - 1)) === 0)
  .to(({ x, c }: any, b: any) => b['i32.shl'](x, b['i32.const'](31 - Math.clz32(c))))
  .rule('eqz-cmp')
  .match('i32.eqz(c)')
  .when(({ c }: any) => c.kind in INVERT)
  .to(({ c }: any, b: any) => b[INVERT[c.kind]](c.arg(0), c.arg(1)))
  .rule('eqz-eqz-cmp')
  // !!(a < b) is (a < b): a comparison is already 0 or 1
  .match('i32.eqz(i32.eqz(c))')
  .when(({ c }: any) => c.kind in INVERT || c.kind.startsWith('f'))
  .to(({ c }: any) => c)
  .rule('ne-zero-cmp')
  .match('i32.ne(c, i32.const 0)')
  .when(({ c }: any) => c.kind in INVERT || /^[if](32|64)\.(eq|ne|lt|gt|le|ge)/.test(c.kind) || c.kind === 'i32.eqz' || c.kind === 'i64.eqz')
  .to(({ c }: any) => c)
  .rule('br_if-ne-zero')
  .match('br_if(i32.ne(x, i32.const 0))')
  .to(({ x }: any, b: any, m: Node) => b.br_if(x, { label: (m.attrs as { label: number }).label }))
  .rule('br_if-eqz-eqz')
  .match('br_if(i32.eqz(i32.eqz(x)))')
  .to(({ x }: any, b: any, m: Node) => b.br_if(x, { label: (m.attrs as { label: number }).label }))
  .rule('drop-pure')
  .match('drop(x)')
  .when(({ x }: any) => pure(x))
  .to((_: any, b: any) => b.nop());

// address arithmetic into the offset: load(x + c) offset o is load(x) offset o + c, for c ≥ 0 (wasm's effective
// address is computed without wrapping, so a negative c cannot move)
for (const name of LOADS)
  peepRules
    .rule(`${name}-offset`)
    .match(`${name}(i32.add(x, i32.const c))`)
    .when(({ c }: any, m: Node) => c >= 0 && (m.attrs as { offset: number }).offset + c <= 0xffffffff)
    .to(({ x, c }: any, b: any, m: Node) => {
      const a = m.attrs as { offset: number; align: number };
      return b[name](x, { offset: a.offset + c, align: a.align });
    });
for (const name of STORES)
  peepRules
    .rule(`${name}-offset`)
    .match(`${name}(i32.add(x, i32.const c), v)`)
    .when(({ c }: any, m: Node) => c >= 0 && (m.attrs as { offset: number }).offset + c <= 0xffffffff)
    .to(({ x, c, v }: any, b: any, m: Node) => {
      const a = m.attrs as { offset: number; align: number };
      return b[name](x, v, { offset: a.offset + c, align: a.align });
    });

export const peep = tk.pass('peep').about('peepholes on wasm trees').rules(peepRules);

export interface OptOptions {
  check?: boolean;
}

/** optimize every function's tree in place: fold, then the peepholes and folding again until nothing changes */
export function optimize(m: ModuleOut, opts: OptOptions = {}): void {
  void opts;
  const pipeline = tk.fixpoint(tk.seq(fold, peep), { max: 20 });
  for (const f of m.funcs) f.root = f.root.apply(pipeline);
  void i32c;
}
