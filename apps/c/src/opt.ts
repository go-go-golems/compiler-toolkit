// opt.ts — the tree optimizations, as toolkit passes over each function's tree: constant folding (`fold`, which
// evaluates an op whose operands are constants with the op's own eval, that is apps/wasm's semantics) and a rule set
// of peepholes (`peep`: identities, address arithmetic folded into a load's or store's offset, inverted comparisons,
// multiplications by powers of two). The toolkit's std.fold assumes one constant op with one attribute; wasm has four
// typed constants, so the fold here is a small .each pass instead (README: where the toolkit did not fit).

import { tk } from '@go-go-golems/compiler-toolkit';
import { LOADS, STORES } from '@go-go-golems/ctk-mid';
import type { ModuleOut } from './codegen.ts';
import { W, isConst, resultType, treeConstOf } from '@go-go-golems/ctk-wasm';
import { inlineCalls, pruneFunctions, quiet } from './inline.ts';
import { cse } from './cse.ts';
import { licm } from './licm.ts';
import { sr } from './sr.ts';
import { tre } from './tre.ts';
import type { Node } from '@go-go-golems/ctk-wasm';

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
    const { op, attr } = treeConstOf(rt);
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
  .when(({ c }: any) => /^[if](32|64)\.(eqz?|ne|[lg][te](_[su])?)$/.test(c.kind))
  .to(({ c }: any) => c)
  .rule('ne-zero-cmp')
  .match('i32.ne(c, i32.const 0)')
  .when(({ c }: any) => /^[if](32|64)\.(eqz?|ne|[lg][te](_[su])?)$/.test(c.kind))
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

// constants outward (C3): `a[j + 1]` is `a + ((j + 1) << 2)`, and as `(a + (j << 2)) + 4` it shares the base
// `a + (j << 2)` with `a[j]` (cse.ts), its 4 moves into the access's offset (below), and apps/wasm's check passes, which
// split an address into a base value and a constant, see both accesses on one base. Each rewrite is an identity of
// wrapping i32 arithmetic (shl and mul distribute over add modulo 2^32; add is associative), so it is exact. A rule
// set of its own (`reassoc`, in the fixpoint after `peep`), so that PassOptions can turn it off.
export const reassocRules = tk.rules('reassoc', W as any);
reassocRules
  .rule('sub-const')
  .match('i32.sub(x, i32.const c)')
  .when(({ c }: any) => c !== 0 && c !== -0x80000000)
  .to(({ x, c }: any, b: any) => b['i32.add'](x, b['i32.const'](-c | 0)))
  .rule('shl-add-const')
  .match('i32.shl(i32.add(x, i32.const a), i32.const k)')
  .to(({ x, a, k }: any, b: any) => b['i32.add'](b['i32.shl'](x, b['i32.const'](k)), b['i32.const']((a << (k & 31)) | 0)))
  .rule('mul-add-const')
  .match('i32.mul(i32.add(x, i32.const a), i32.const c)')
  .to(({ x, a, c }: any, b: any) => b['i32.add'](b['i32.mul'](x, b['i32.const'](c)), b['i32.const'](Math.imul(a, c))))
  .rule('add-const-out-right')
  .match('i32.add(x, i32.add(y, i32.const c))')
  .when(({ x }: any) => !isConst(x))
  .to(({ x, y, c }: any, b: any) => b['i32.add'](b['i32.add'](x, y), b['i32.const'](c)))
  .rule('add-const-out-left')
  .match('i32.add(i32.add(x, i32.const c), y)')
  .when(({ y }: any) => !isConst(y))
  .to(({ x, y, c }: any, b: any) => b['i32.add'](b['i32.add'](x, y), b['i32.const'](c)));
export const reassoc = tk.pass('reassoc').about('constants outward in i32 address arithmetic').rules(reassocRules);

/**
 * an upper bound of an i32 expression that is known to be non-negative (as a signed number), or null: constants,
 * zero-extending narrow loads, masks, unsigned shifts right, comparisons, and sums, products and shifts of such values
 * while the bound stays below 2^31
 */
export function nonNegBound(x: Node): number | null {
  const LIM = 0x7fffffff;
  const k = (v: Node): number | null => (v.kind === 'i32.const' ? (v.attrs as { value: number }).value : null);
  const ok = (n: number | null): number | null => (n !== null && n >= 0 && n <= LIM ? n : null);
  switch (x.kind) {
    case 'i32.const':
      return ok(k(x));
    case 'i32.load8_u':
      return 0xff;
    case 'i32.load16_u':
      return 0xffff;
    case 'i32.and': {
      const m = k(x.args[1]) ?? k(x.args[0]);
      if (m !== null && m >= 0) return m;
      const a = nonNegBound(x.args[0]),
        b = nonNegBound(x.args[1]);
      return a !== null ? (b !== null ? Math.min(a, b) : a) : b;
    }
    case 'i32.shr_u': {
      const s = k(x.args[1]);
      if (s === null || (s & 31) === 0) return null;
      return Math.floor(0xffffffff / 2 ** (s & 31));
    }
    case 'i32.rem_u': {
      const d = k(x.args[1]);
      return d !== null && d > 0 ? d - 1 : null;
    }
    case 'i32.shl': {
      const a = nonNegBound(x.args[0]),
        s = k(x.args[1]);
      return a === null || s === null ? null : ok(a * 2 ** (s & 31));
    }
    case 'i32.mul': {
      const a = nonNegBound(x.args[0]),
        b = nonNegBound(x.args[1]);
      return a === null || b === null ? null : ok(a * b);
    }
    case 'i32.add': {
      const a = nonNegBound(x.args[0]),
        b = nonNegBound(x.args[1]);
      return a === null || b === null ? null : ok(a + b);
    }
    case 'select': {
      const a = nonNegBound(x.args[0]),
        b = nonNegBound(x.args[1]);
      return a === null || b === null ? null : Math.max(a, b);
    }
    default:
      return /^[if](32|64)\.(eqz?|ne|[lg][te](_[su])?)$/.test(x.kind) ? 1 : null;
  }
}

/**
 * Below this address no object lives, so no valid access reaches it. codegen.ts lays out linear memory as: static data
 * from DATA_BASE (1024) up to dataEnd; the shadow stack above it, growing down from stackTop = dataEnd rounded up to 16
 * plus the stack size, to dataEnd; the heap from __heap_base = stackTop upwards (malloc.c starts at __heap_base and
 * grows memory at the end). Addresses 0–1023 hold nothing: a load there is a null pointer's (undefined in C).
 */
const LOWEST_OBJECT = 1024;

/**
 * whether load(x + c) offset o may become load(x) offset o + c (c ≥ 0). The program accesses A = r + o with
 * r = (x + c) mod 2^32; with c in the offset, wasm accesses x + c + o computed without wrapping (x taken as unsigned),
 * which is A unless x + c ≥ 2^32, and that happens exactly when r < c. An access the program may make is to an
 * object, so A ≥ LOWEST_OBJECT and r ≥ LOWEST_OBJECT - o: when o + c ≤ LOWEST_OBJECT, r ≥ c and the fold is exact.
 * Otherwise c is (or holds) a global's address, or o is a large field's offset, and the rest of the sum may be
 * negative: `G[i + 1]` with i = -1 is `i + (G + 1)` once peep gathers the constants (`add-add`), and SQLite's
 * `aScale[g + 13]` with g < 0 is `(g << 3) + (aScale + 104)` after reassoc's `shl-add-const`; the fold then accesses
 * 2^32 + A. So then x must be known to lie in [0, 2^31) (nonNegBound): with c < 2^31 (a non-negative i32 constant),
 * x + c < 2^32 and nothing wraps. (CTK-011 rung 5; test/programs/neg-index.c.)
 */
const foldable = (x: Node, c: number, offset: number): boolean =>
  c >= 0 && offset + c <= 0xffffffff && (offset + c <= LOWEST_OBJECT || nonNegBound(x) !== null);

// address arithmetic into the offset: load(x + c) offset o is load(x) offset o + c, when x + c cannot wrap (above)
for (const name of LOADS)
  peepRules
    .rule(`${name}-offset`)
    .match(`${name}(i32.add(x, i32.const c))`)
    .when(({ x, c }: any, m: Node) => foldable(x, c, (m.attrs as { offset: number }).offset))
    .to(({ x, c }: any, b: any, m: Node) => {
      const a = m.attrs as { offset: number; align: number };
      return b[name](x, { offset: a.offset + c, align: a.align });
    });
for (const name of STORES)
  peepRules
    .rule(`${name}-offset`)
    .match(`${name}(i32.add(x, i32.const c), v)`)
    .when(({ x, c }: any, m: Node) => foldable(x, c, (m.attrs as { offset: number }).offset))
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
// `select(a, e, c)` evaluates the arms before the condition, C the condition first: the arms must not read what the
// condition writes. Cheap arms read only locals and globals; a call cannot change the caller's locals, but it can
// change a global (the stack pointer), as can a global.set.
const writes = (v: Node, out: { locals: Set<number>; globals: boolean }): typeof out => {
  if (v.kind === 'local.set' || v.kind === 'local.tee') out.locals.add((v.attrs as { local: number }).local);
  else if (v.kind === 'global.set' || v.kind === 'call' || v.kind === 'call_indirect') out.globals = true;
  for (const a of v.args) writes(a, out);
  return out;
};
const readsAny = (v: Node, w: { locals: Set<number>; globals: boolean }): boolean =>
  (v.kind === 'local.get' && w.locals.has((v.attrs as { local: number }).local)) ||
  (v.kind === 'global.get' && w.globals) ||
  v.args.some((a: Node) => readsAny(a, w));
peepRules
  .rule('if-select')
  .match('if(c, seq(a), seq(e))')
  .when(({ c, a, e }: any, m: Node) => {
    if ((m.attrs as { type: string }).type === '' || !cheap(a) || !cheap(e)) return false;
    const w = writes(c, { locals: new Set(), globals: false });
    return !readsAny(a, w) && !readsAny(e, w);
  })
  .to(({ c, a, e }: any, b: any) => b.select(a, e, c));

// constants to the right of commutative operators, so that the rules above, written `x op c`, see them
for (const w of ['i32', 'i64'])
  for (const o of ['add', 'mul', 'and', 'or', 'xor'])
    peepRules
      .rule(`${w}.${o}-const-right`)
      .match(`${w}.${o}(k, x)`)
      .when(({ k, x }: any) => isConst(k) && !isConst(x))
      .to(({ k, x }: any, b: any) => b[`${w}.${o}`](x, k));

// a byte or halfword store keeps only the low bits: masking them first is redundant
peepRules
  .rule('store8-mask')
  .match('i32.store8(p, i32.and(v, i32.const c))')
  .when(({ c }: any) => (c & 0xff) === 0xff)
  .to(({ p, v }: any, b: any, m: Node) => b['i32.store8'](p, v, { ...(m.attrs as object) }))
  .rule('store16-mask')
  .match('i32.store16(p, i32.and(v, i32.const c))')
  .when(({ c }: any) => (c & 0xffff) === 0xffff)
  .to(({ p, v }: any, b: any, m: Node) => b['i32.store16'](p, v, { ...(m.attrs as object) }));

// little-endian byte assembly, `p[0] | p[1] << 8 | p[2] << 16 | p[3] << 24` (four byte loads at consecutive offsets
// from one address, the ors grouped in any way), is one unaligned i32.load: wasm memory is little-endian, and the one
// load traps exactly when one of the four would (byte loads have no other effect). The address is evaluated once
// instead of four times, so it must be quiet (reads, no writes or calls).
const orTerms = (v: Node, out: Node[]): Node[] => {
  if (v.kind === 'i32.or') {
    orTerms(v.args[0], out);
    orTerms(v.args[1], out);
  } else out.push(v);
  return out;
};
const byteLoad = (t: Node): { p: Node; off: number; shift: number } | null => {
  let shift = 0;
  if (t.kind === 'i32.shl' && t.args[1].kind === 'i32.const') {
    shift = Number((t.args[1].attrs as { value: number }).value);
    t = t.args[0];
  }
  if (t.kind !== 'i32.load8_u') return null;
  return { p: t.args[0], off: (t.attrs as { offset: number }).offset, shift };
};
const leWord = (v: Node): { p: Node; off: number } | null => {
  const terms = orTerms(v, []);
  if (terms.length !== 4) return null;
  const bytes = terms.map(byteLoad);
  if (bytes.some(x => !x)) return null;
  const lo = bytes.find(x => x!.shift === 0);
  if (!lo || !quiet(lo.p)) return null;
  const shifts = new Set(bytes.map(x => x!.shift));
  if (![0, 8, 16, 24].every(k => shifts.has(k))) return null;
  return bytes.every(x => same(x!.p, lo.p) && x!.off === lo.off + x!.shift / 8) ? lo : null;
};
peepRules
  .rule('i32-load-le')
  .match('i32.or(l, r)')
  .when((_: any, m: Node) => !!leWord(m))
  .to((_: any, b: any, m: Node) => {
    const w = leWord(m)!;
    return b['i32.load'](w.p, { offset: w.off, align: 0 });
  });

export const peep = tk.pass('peep').about('peepholes on wasm trees').rules(peepRules);

/**
 * the stores of a little-endian word, `p[0] = v; p[1] = v >> 8; p[2] = v >> 16; p[3] = v >> 24` (four adjacent
 * statements: byte stores at consecutive offsets from one address), are one unaligned i32.store. The address and v
 * are evaluated once instead of four times, so they must read no memory (the stores could change what they read)
 * and have no effects. One difference: when the word straddles the end of memory, the four stores write the bytes
 * that fit before the one that traps, the single store writes none (clang makes the same rewrite).
 */
const noMemory = (v: Node): boolean =>
  (v.pure || v.kind === 'local.get' || v.kind === 'global.get') && v.args.every(noMemory);
const unmask = (v: Node): Node =>
  v.kind === 'i32.and' && v.args[1].kind === 'i32.const' && ((v.args[1].attrs as { value: number }).value & 0xff) === 0xff ? v.args[0] : v;
const byteStore = (s: Node): { p: Node; off: number; v: Node; shift: number } | null => {
  if (s.kind !== 'i32.store8') return null;
  let v = unmask(s.args[1]);
  let shift = 0;
  if (v.kind === 'i32.shr_u' && v.args[1].kind === 'i32.const') {
    shift = Number((v.args[1].attrs as { value: number }).value);
    v = v.args[0];
  }
  return { p: s.args[0], off: (s.attrs as { offset: number }).offset, v, shift };
};
const leStore = (run: Node[]): { p: Node; off: number; v: Node } | null => {
  const st = run.map(byteStore);
  if (st.some(x => !x)) return null;
  const lo = st[0]!;
  if (!noMemory(lo.p) || !noMemory(lo.v)) return null;
  return st.every((x, k) => x!.shift === 8 * k && x!.off === lo.off + k && same(x!.p, lo.p) && same(x!.v, lo.v)) ? lo : null;
};
export const combineStores = tk
  .pass('combine-stores')
  .about('four byte stores of a little-endian word become one i32.store')
  .each((v: Node) => {
    if (v.kind !== 'seq' || v.args.length < 4) return;
    // the statements, with each run of four byte stores replaced by its word (in `words`: a tree value is never
    // asked for a property it does not have, which the toolkit's checked mode, TK_CHECKS=1, reports as an error)
    const out: (Node | { p: Node; off: number; v: Node })[] = [];
    const words = new Set<object>();
    for (let i = 0; i < v.args.length; i++) {
      const w = i + 4 <= v.args.length ? leStore(v.args.slice(i, i + 4)) : null;
      if (w) {
        out.push(w);
        words.add(w);
        i += 3;
      } else out.push(v.args[i]);
    }
    if (!words.size) return;
    v.replaceWith((b: any) =>
      b.seq(
        ...out.map(x => {
          if (!words.has(x)) return x;
          const w = x as { p: Node; off: number; v: Node };
          return b['i32.store'](w.p, w.v, { offset: w.off, align: 0 });
        }),
      ),
    );
  });

/** the passes after the fixpoint, each on by default (`false` turns one off, for A/B measurements) */
export interface PassOptions {
  /** constants outward in i32 address arithmetic (the `reassoc` rules, in the fixpoint) */
  reassoc?: boolean;
  /** accumulator recursion elimination (tre.ts) */
  tre?: boolean;
  /** loop-invariant code motion (licm.ts) */
  licm?: boolean;
  /** strength reduction of induction-variable addresses (sr.ts) */
  sr?: boolean;
  /** common subexpressions of local arithmetic (cse.ts) */
  cse?: boolean;
  /** CSE of loads too (between stores and calls) */
  loads?: boolean;
}

export interface OptOptions {
  /** check the trees' invariants after each pass (checkTree) */
  check?: boolean;
  passes?: PassOptions;
}

/**
 * the invariants of a function's tree, which emission relies on: every branch (and every call's unwinding pad, which
 * emission turns into a branch) names a label that is open around it,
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
    } else if ((v.kind === 'call' || v.kind === 'call_indirect') && typeof a.unwind === 'number') {
      if (!open.includes(a.unwind)) bad(v, `unwinding pad ${a.unwind} is not open`);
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
  const on = (k: keyof PassOptions) => opts.passes?.[k] !== false;
  const ra = on('reassoc') ? [reassoc, ...(opts.check ? [checked('reassoc')] : [])] : [];
  const passes = opts.check
    ? tk.seq(fold, checked('fold'), peep, checked('peep'), ...ra, combineStores, checked('combine-stores'))
    : tk.seq(fold, peep, ...ra, combineStores);
  const pipeline = tk.fixpoint(passes, { max: 20 });
  for (const f of m.funcs) f.root = f.root.apply(pipeline);
  if (inlineCalls(m)) {
    for (const f of m.funcs) f.root = f.root.apply(pipeline);
    pruneFunctions(m);
  }
  if (on('tre')) {
    tre(m);
    if (opts.check) for (const f of m.funcs) checkTree(f.root, `${f.name} after tre`);
  }
  if (on('licm')) {
    licm(m);
    if (opts.check) for (const f of m.funcs) checkTree(f.root, `${f.name} after licm`);
  }
  if (on('sr')) {
    sr(m);
    if (opts.check) for (const f of m.funcs) checkTree(f.root, `${f.name} after sr`);
  }
  if (on('cse')) {
    cse(m, { loads: on('loads') });
    if (opts.check) for (const f of m.funcs) checkTree(f.root, `${f.name} after cse`);
  }
}
