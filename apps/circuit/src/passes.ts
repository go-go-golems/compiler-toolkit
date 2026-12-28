// passes.ts — the CK optimizer: rewrite rules for JavaScript
// numbers. The default sign rules assume that a zero from a
// subtraction need not keep its sign. Use strictZero to retain it.
// Neither mode can discard x + 0 or replace x * 0 with 0.

import { tk } from '@go-go-golems/compiler-toolkit';
import { CK, NAME, ORIGINS, evalOp } from './ir.ts';
import type { Origin, V } from './ir.ts';

const isK = (v: V): boolean =>
  v.kind === 'const' || v.kind === 'bool';

const READS = new Set(['knob', 'input', 'state', 'guess', 's']);

export const fold = tk
  .pass('fold')
  .doc({
    summary:
      'evaluate ops whose arguments are constants, with their own '
      + 'eval',
  })
  .each((v: V) => {
    if (
      !v.hasResult
      || isK(v)
      || READS.has(v.kind)
      || !v.args.length
      || !v.args.every(isK)
    )
      return;
    const r = evalOp(
      v,
      v.args.map((a: V) => a.attrs.value),
      null
    );
    v.replaceWith((b: any) =>
      typeof r === 'boolean' ? b.bool(r) : b.const(r)
    );
  });

const rules = tk
  .rules('identities', CK)
  .rule('mul-one')
  .match('mul(x, const 1)')
  .to(({ x }: any) => x)
  .rule('one-mul')
  .match('mul(const 1, x)')
  .to(({ x }: any) => x)
  .rule('div-one')
  .match('div(x, const 1)')
  .to(({ x }: any) => x)
  .rule('sub-zero')
  .match('sub(x, z@const)')
  .when(({ z }: any) => Object.is(z.attrs.value, 0))
  .to(({ x }: any) => x)
  .rule('neg-neg')
  .match('neg(neg(x))')
  .to(({ x }: any) => x)
  .rule('sub-neg')
  .match('sub(x, neg(y))')
  .to(({ x, y }: any, b: any) => b.add(x, y))
  .rule('add-neg')
  .match('add(x, neg(y))')
  .to(({ x, y }: any, b: any) => b.sub(x, y))
  .rule('mul-neg')
  .match('mul(neg(x), neg(y))')
  .to(({ x, y }: any, b: any) => b.mul(x, y))
  .rule('not-not')
  .match('not(not(c))')
  .to(({ c }: any) => c)
  .rule('select-same')
  .match('select(c, x, x)')
  .to(({ x }: any) => x)
  .rule('select-known')
  .match('select(k@bool, x, y)')
  .to(({ k, x, y }: any) => (k.attrs.value ? x : y))
  .rule('and-true')
  .match('and(k@bool, x)')
  .when(({ k }: any) => k.attrs.value)
  .to(({ x }: any) => x)
  .rule('and-same')
  .match('and(x, x)')
  .to(({ x }: any) => x);

export const simplify = tk
  .pass('simplify')
  .doc({
    summary:
      'identities that hold for every number, NaN and -0 included',
  })
  .rules(rules);

/**
 * Minus signs move outward until they meet and cancel, which also
 * lets cse see that g · v and (−g) · v are one product. Two that
 * meet cancel here and not in the next round: every rule on their
 * way out would move both of them.
 * The last two rules can turn a zero's sign around, and nothing
 * else: x − y and −(y − x) are the same number otherwise.
 * A circuit never divides by a zero, so no later value can tell.
 */
const signs = tk
  .rules('signs', CK)
  .rule('neg-neg')
  .match('neg(neg(x))')
  .to(({ x }: any) => x)
  .rule('mul-out')
  .match('mul(neg(x), y)')
  .to(({ x, y }: any, b: any) => b.neg(b.mul(x, y)))
  .rule('mul-out-r')
  .match('mul(x, neg(y))')
  .to(({ x, y }: any, b: any) => b.neg(b.mul(x, y)))
  .rule('mul-minus')
  .match('mul(x, k@const)')
  .when(({ k }: any) => k.attrs.value < 0)
  .to(({ x, k }: any, b: any) =>
    b.neg(b.mul(x, b.const(-k.attrs.value)))
  )
  .rule('mul-minus-l')
  .match('mul(k@const, x)')
  .when(({ k }: any) => k.attrs.value < 0)
  .to(({ x, k }: any, b: any) =>
    b.neg(b.mul(b.const(-k.attrs.value), x))
  )
  .rule('div-out')
  .match('div(neg(x), y)')
  .to(({ x, y }: any, b: any) => b.neg(b.div(x, y)))
  .rule('div-out-r')
  .match('div(x, neg(y))')
  .to(({ x, y }: any, b: any) => b.neg(b.div(x, y)))
  .rule('add-minus')
  .match('add(x, k@const)')
  .when(({ k }: any) => k.attrs.value < 0)
  .to(({ x, k }: any, b: any) => b.sub(x, b.const(-k.attrs.value)))
  .rule('sub-minus')
  .match('sub(x, k@const)')
  .when(({ k }: any) => k.attrs.value < 0)
  .to(({ x, k }: any, b: any) => b.add(x, b.const(-k.attrs.value)))
  .rule('add-neg-l')
  .match('add(neg(x), y)')
  .to(({ x, y }: any, b: any) => b.sub(y, x))
  .rule('neg-sub')
  .match('neg(sub(x, y))')
  .to(({ x, y }: any, b: any) => b.sub(y, x))
  .rule('sub-out')
  .match('sub(neg(x), y)')
  .to(({ x, y }: any, b: any) => b.neg(b.add(x, y)));

export const tidy = tk
  .pass('signs')
  .doc({ summary: 'move minus signs outward until they cancel' })
  .rules(signs);

const keyOf = (x: unknown): string =>
  typeof x === 'number' && Object.is(x, -0) ? '-0' : String(x);

export const cse = tk
  .pass('cse')
  .doc({ summary: 'merge values that compute the same thing' })
  .run((fn: any) => {
    const seen = new Map<string, V>();
    const merged = new Map<V, Map<string, Origin>>();
    for (const v of fn.values() as V[]) {
      if (v.erased || !v.hasResult) continue;
      const ids = v.args.map((a: V) => a.id);
      if (v.kind === 'add' || v.kind === 'mul')
        // a + b and b + a have the same bits
        ids.sort((p, q) => p! - q!);
      const attrs = Object.values(v.attrs).map(keyOf);
      const key = [v.kind, attrs.join(), ids.join()].join('|');
      const got = seen.get(key);
      if (got) {
        if (NAME.get(v) && !NAME.get(got))
          NAME.set(got, NAME.get(v)!);
        const src = ORIGINS.get(v);
        if (src) {
          // replaceWith handles an empty destination. Two annotated
          // copies require a union. Accumulate once per equivalence class.
          let all = merged.get(got);
          if (!all) {
            all = new Map();
            for (const o of ORIGINS.get(got) ?? [])
              all.set(JSON.stringify(o), o);
            merged.set(got, all);
          }
          for (const o of src) all.set(JSON.stringify(o), o);
        }
        v.replaceWith(got);
      } else seen.set(key, v);
    }
    for (const [v, all] of merged)
      ORIGINS.set(v, Object.freeze([...all.values()]));
  });

export const pipeline = tk.fixpoint(
  tk.seq(fold, simplify, tidy, cse, tk.std.dce),
  { max: 30 }
);

// Both of these sign moves reverse the sign of a cancelling zero.
const strictSigns = tk.pass('strict-signs').rules(
  signs.without('neg-sub', 'sub-out')
);
const strictPipeline = tk.fixpoint(
  tk.seq(fold, simplify, strictSigns, cse, tk.std.dce),
  { max: 30 }
);

export interface PassReport {
  before: any;
  built: number;
  kept: number;
  counts: Record<string, number>;
  ms: number;
}

export function optimize(mod: any, strictZero = false): PassReport {
  const t0 = performance.now();
  const before = mod.snapshot();
  const size = () =>
    mod.fns.reduce(
      (n: number, f: any) =>
        n + f.values().filter((v: V) => v.hasResult).length,
      0
    );
  const built = size();
  mod.apply(strictZero ? strictPipeline : pipeline);
  const counts: Record<string, number> = {};
  for (const e of mod.diff(before).events) {
    const k = String(e.by).split(':')[0];
    counts[k] = (counts[k] ?? 0) + 1;
  }
  return {
    before, built,
    kept: size(),
    counts,
    ms: performance.now() - t0,
  };
}
