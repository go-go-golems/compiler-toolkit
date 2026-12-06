// opt.ts — the tree optimizations, as toolkit passes over each function's tree: constant folding (`fold`, which
// evaluates an op whose operands are constants with the op's own eval, that is apps/wasm's semantics) and a rule set
// of peepholes (`peep`: identities, address arithmetic folded into a load's or store's offset, inverted comparisons,
// multiplications by powers of two). The toolkit's std.fold assumes one constant op with one attribute; wasm has four
// typed constants, so the fold here is a small .each pass instead (README: where the toolkit did not fit).

import { tk } from '@go-go-golems/compiler-toolkit';
import { LOADS, STORES } from '@go-go-golems/ctk-wasm';
import type { ModuleOut } from './codegen.ts';
import { W, constOf, isConst, resultType } from './wir.ts';
import { inlineCalls, pruneFunctions, quiet } from './inline.ts';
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

// rotates: (x << k) | (x >> (32 - k)) is rotl(x, k) under wasm's shift semantics (counts taken modulo the width), for
// every k, so the rewrite is exact; the two copies of x (and of k) must be the same side-effect-free tree
const same = (a: Node, b: Node): boolean =>
  a.kind === b.kind &&
  JSON.stringify(a.attrs, (_, v) => (typeof v === 'bigint' ? `${v}n` : v)) === JSON.stringify(b.attrs, (_, v) => (typeof v === 'bigint' ? `${v}n` : v)) &&
  a.args.length === b.args.length &&
  a.args.every((x: Node, i: number) => same(x, b.args[i]));
for (const w of ['i32', 'i64'] as const) {
  const bits = w === 'i32' ? 32 : 64;
  const cv = (v: Node) => (v.kind === `${w}.const` ? Number((v.attrs as { value: number | bigint }).value) : null);
  const rot = (l: Node, r: Node): { x: Node; k: Node } | null => {
    // l = x << k, r = x >>> (bits - k) (or constants a + b = bits)
    if (l.kind !== `${w}.shl` || r.kind !== `${w}.shr_u`) return null;
    const [x, k] = l.args,
      [x2, k2] = r.args;
    if (!same(x, x2) || !quiet(x)) return null;
    const a = cv(k),
      c = cv(k2);
    if (a !== null && c !== null) return (a + c) % bits === 0 ? { x, k } : null;
    if (k2.kind === `${w}.sub` && cv(k2.args[0]) === bits && same(k2.args[1], k) && quiet(k)) return { x, k };
    return null;
  };
  peepRules
    .rule(`${w}-rotl`)
    .match(`${w}.or(l, r)`)
    .when(({ l, r }: any) => !!(rot(l, r) ?? rot(r, l)))
    .to(({ l, r }: any, b: any) => {
      const { x, k } = (rot(l, r) ?? rot(r, l))!;
      return b[`${w}.rotl`](x, k);
    });
}

// unsigned division and remainder by a power of two are a shift and a mask
peepRules
  .rule('i32.div_u-pow2')
  .match('i32.div_u(x, i32.const c)')
  .when(({ c }: any) => c !== 0 && ((c >>> 0) & ((c >>> 0) - 1)) === 0)
  .to(({ x, c }: any, b: any) => b['i32.shr_u'](x, b['i32.const'](31 - Math.clz32(c >>> 0))))
  .rule('i32.rem_u-pow2')
  .match('i32.rem_u(x, i32.const c)')
  .when(({ c }: any) => c !== 0 && ((c >>> 0) & ((c >>> 0) - 1)) === 0)
  .to(({ x, c }: any, b: any) => b['i32.and'](x, b['i32.const'](((c >>> 0) - 1) | 0)));
const pow2_64 = (c: bigint) => {
  const u = BigInt.asUintN(64, c);
  return u !== 0n && (u & (u - 1n)) === 0n;
};
peepRules
  .rule('i64.div_u-pow2')
  .match('i64.div_u(x, i64.const c)')
  .when(({ c }: any) => pow2_64(c))
  .to(({ x, c }: any, b: any) => b['i64.shr_u'](x, b['i64.const'](BigInt(BigInt.asUintN(64, c).toString(2).length - 1))))
  .rule('i64.rem_u-pow2')
  .match('i64.rem_u(x, i64.const c)')
  .when(({ c }: any) => pow2_64(c))
  .to(({ x, c }: any, b: any) => b['i64.and'](x, b['i64.const'](BigInt.asIntN(64, BigInt.asUintN(64, c) - 1n))));

// c ? a : b with two cheap arms that cannot trap or write is a select (both arms are evaluated)
const cheap = (v: Node, budget = 4): boolean => {
  const ok = /^(local\.get|global\.get|[if](32|64)\.const)$/.test(v.kind) || (v.pure && v.args.length > 0);
  return ok && budget > 0 && v.args.every((a: Node) => cheap(a, budget - 1));
};
peepRules
  .rule('if-select')
  .match('if(c, seq(a), seq(e))')
  .when(({ a, e }: any, m: Node) => (m.attrs as { type: string }).type !== '' && cheap(a) && cheap(e))
  .to(({ c, a, e }: any, b: any) => b.select(a, e, c));

export const peep = tk.pass('peep').about('peepholes on wasm trees').rules(peepRules);

export interface OptOptions {
  /** check the trees' invariants after each pass (checkTree) */
  check?: boolean;
}

/**
 * the invariants of a function's tree, which emission relies on: every branch names a label that is open around it,
 * an `if` has a condition and two `seq` arms, and no value is used twice (it is a tree)
 */
export function checkTree(root: Node, where: string): void {
  const open: number[] = [];
  const seen = new Set<Node>();
  const bad = (v: Node, msg: string): never => {
    throw new Error(`${where}: ${v.kind}: ${msg}`);
  };
  const walk = (v: Node): void => {
    if (seen.has(v)) bad(v, 'used twice (the tree is a DAG)');
    seen.add(v);
    if (v.erased) bad(v, 'erased value in the tree');
    const a = v.attrs as Record<string, any>;
    if (v.kind === 'br' || v.kind === 'br_if') {
      if (!open.includes(a.label)) bad(v, `label ${a.label} is not open`);
    } else if (v.kind === 'br_table') {
      for (const l of [...a.labels, a.dflt]) if (!open.includes(l)) bad(v, `label ${l} is not open`);
    }
    if (v.kind === 'if') {
      if (v.args.length !== 3 || v.args[1].kind !== 'seq' || v.args[2].kind !== 'seq') bad(v, 'an if needs a condition and two seq arms');
      walk(v.args[0]);
      open.push(a.label);
      walk(v.args[1]);
      walk(v.args[2]);
      open.pop();
      return;
    }
    if (v.kind === 'blk' || v.kind === 'loop') open.push(a.label);
    for (const c of v.args) walk(c);
    if (v.kind === 'blk' || v.kind === 'loop') open.pop();
  };
  walk(root);
}

/** a pass that checks the tree it is applied to (for --check) */
const checked = (after: string) =>
  tk.pass(`check(${after})`).run((fn: any) => {
    if (fn.root) checkTree(fn.root, `after ${after}`);
  });

/**
 * optimize every function's tree in place: fold and the peepholes until nothing changes, then inline small leaf
 * functions into their callers (inline.ts) and run the passes again on the callers
 */
export function optimize(m: ModuleOut, opts: OptOptions = {}): void {
  const passes = opts.check ? tk.seq(fold, checked('fold'), peep, checked('peep')) : tk.seq(fold, peep);
  const pipeline = tk.fixpoint(passes, { max: 20 });
  for (const f of m.funcs) f.root = f.root.apply(pipeline);
  if (inlineCalls(m)) {
    for (const f of m.funcs) f.root = f.root.apply(pipeline);
    pruneFunctions(m);
  }
}
