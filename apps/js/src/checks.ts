// checks.ts — check elimination on tjs: remove the checks that facts known at the check make impossible.
//
// The facts come from two places:
//   constants        an int32_constant is its own range: a divisor of 2 is not zero and not -1
//   branches         a block reached only by one edge of a `br` knows the branch's condition there: the body of
//                    `while (b !== 0)` knows b is not zero, the body of `for (…; i < n; …)` knows i < n, so i <= 2^31 - 2
// A fact about an SSA value holds in every block the edge's target dominates, so the pass walks the dominator tree and
// keeps the facts in scope: entering a block adds the facts of the edge it is reached by, leaving it removes them.
//
// What a fact is: a range [lo, hi] of int32 values, a mark that the value is not zero, and the divisors the value is
// known to be a multiple of (from `x % c === 0`). Ranges come only from constants and comparisons: an op's result is
// assumed to be any int32. That is weak, and sound: a range is never narrower than the values the program can produce.
//
// For each check a checked op still makes, a rule says when the facts make it impossible (RULES). The pass removes those
// checks from the op's `checks`; an op with none left is replaced by its plain form, which is pure.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block as TkBlock, Fn } from '@go-go-golems/compiler-toolkit';
import { ARITH, INT32_MAX, INT32_MIN, checksOf } from './tjs.ts';
import type { CheckKind } from './tjs.ts';

type V = AnyValue;
type Block = TkBlock<any>;
type AnyFn = Fn<any>;

interface Fact {
  lo: number;
  hi: number;
  nonzero: boolean;
  /** divisors the value is a multiple of */
  multipleOf: number[];
}
const FULL: Fact = { lo: INT32_MIN, hi: INT32_MAX, nonzero: false, multipleOf: [] };

/** facts in scope, with an undo log per open block */
class Facts {
  declare map: Map<V, Fact>;
  declare log: [V, Fact | undefined][];
  declare marks: number[];
  constructor() {
    this.map = new Map();
    this.log = [];
    this.marks = [];
  }
  enter(): void {
    this.marks.push(this.log.length);
  }
  leave(): void {
    const m = this.marks.pop()!;
    while (this.log.length > m) {
      const [v, old] = this.log.pop()!;
      if (old) this.map.set(v, old);
      else this.map.delete(v);
    }
  }
  of(v: V): Fact {
    const f = this.map.get(v);
    if (f) return f;
    if (v.kind === 'int32_constant') {
      const k = v.attrs.value as number;
      return { lo: k, hi: k, nonzero: k !== 0, multipleOf: [] };
    }
    return FULL;
  }
  /** narrow what is known about v */
  narrow(v: V, n: Partial<Fact>): void {
    if (v.kind === 'int32_constant') return;
    const f = this.of(v);
    const next: Fact = {
      lo: Math.max(f.lo, n.lo ?? INT32_MIN),
      hi: Math.min(f.hi, n.hi ?? INT32_MAX),
      nonzero: f.nonzero || !!n.nonzero,
      multipleOf: [...f.multipleOf, ...(n.multipleOf ?? [])],
    };
    this.log.push([v, this.map.get(v)]);
    this.map.set(v, next);
  }
  nonzero(v: V): boolean {
    const f = this.of(v);
    return f.nonzero || f.lo > 0 || f.hi < 0;
  }
}

/** what is known about the operands of a comparison when it is `truth` */
function learn(facts: Facts, c: V, truth: boolean): void {
  const [x, y] = c.args as V[];
  const less = (a: V, b: V, strict: boolean) => {
    // a < b (strict) or a <= b
    const d = strict ? 1 : 0;
    const A = facts.of(a),
      B = facts.of(b);
    facts.narrow(a, { hi: B.hi - d });
    facts.narrow(b, { lo: A.lo + d });
  };
  switch (c.kind) {
    case 'int32_lt':
      return truth ? less(x, y, true) : less(y, x, false);
    case 'int32_le':
      return truth ? less(x, y, false) : less(y, x, true);
    case 'int32_gt':
      return truth ? less(y, x, true) : less(x, y, false);
    case 'int32_ge':
      return truth ? less(y, x, false) : less(x, y, true);
    case 'int32_eq': {
      for (const [a, b] of [
        [x, y],
        [y, x],
      ] as const) {
        if (b.kind !== 'int32_constant') continue;
        const k = b.attrs.value as number;
        if (!truth) {
          if (k === 0) facts.narrow(a, { nonzero: true });
          continue;
        }
        facts.narrow(a, { lo: k, hi: k, nonzero: k !== 0 });
        // (n % c) === 0: n is a multiple of c
        if (k === 0 && (a.kind === 'checked_int32_mod' || a.kind === 'int32_mod') && a.args[1].kind === 'int32_constant') facts.narrow(a.args[0], { multipleOf: [a.args[1].attrs.value as number] });
      }
      return;
    }
    case 'int32_to_bit':
      return truth ? facts.narrow(x, { nonzero: true }) : facts.narrow(x, { lo: 0, hi: 0 });
    case 'bit_not':
      return learn(facts, x, !truth);
  }
}

/** for each checked op and check: whether the facts make the check impossible */
const RULES: Record<string, Partial<Record<CheckKind, (f: Facts, x: V, y: V) => boolean>>> = {
  checked_int32_add: { overflow: (f, x, y) => f.of(x).lo + f.of(y).lo >= INT32_MIN && f.of(x).hi + f.of(y).hi <= INT32_MAX },
  checked_int32_sub: { overflow: (f, x, y) => f.of(x).lo - f.of(y).hi >= INT32_MIN && f.of(x).hi - f.of(y).lo <= INT32_MAX },
  checked_int32_mul: {
    overflow: (f, x, y) => {
      const X = f.of(x),
        Y = f.of(y);
      return [X.lo * Y.lo, X.lo * Y.hi, X.hi * Y.lo, X.hi * Y.hi].every(p => p >= INT32_MIN && p <= INT32_MAX);
    },
    // -0 needs a zero operand and a negative one
    minus_zero: (f, x, y) => (f.nonzero(x) || f.of(y).lo >= 0) && (f.nonzero(y) || f.of(x).lo >= 0),
  },
  checked_int32_div: {
    zero: (f, _x, y) => f.nonzero(y),
    overflow: (f, x, y) => f.of(x).lo > INT32_MIN || f.of(y).lo >= 0 || f.of(y).hi < -1,
    minus_zero: (f, x, y) => f.nonzero(x) || f.of(y).lo >= 0,
    remainder: (f, x, y) => y.kind === 'int32_constant' && (Math.abs(y.attrs.value as number) === 1 || f.of(x).multipleOf.includes(y.attrs.value as number)),
  },
  checked_int32_mod: {
    zero: (f, _x, y) => f.nonzero(y),
    minus_zero: (f, x) => f.of(x).lo >= 0,
  },
  checked_int32_neg: {
    minus_zero: (f, x) => f.nonzero(x),
    overflow: (f, x) => f.of(x).lo > INT32_MIN,
  },
  checked_int32_shr_logical: {
    // x >>> c is below 2^31 for x >= 0, and for any x when c is at least 1
    unsigned: (f, x, y) => f.of(x).lo >= 0 || (y.kind === 'int32_constant' && ((y.attrs.value as number) & 31) >= 1),
  },
};

export interface CheckStats {
  /** checks in the function before the pass, and the checks it removed, by kind */
  before: number;
  removed: Partial<Record<CheckKind, number>>;
}

/** Remove the impossible checks of one tjs function; returns what it did. */
export function eliminateChecks(fn: AnyFn): CheckStats {
  const stats: CheckStats = { before: 0, removed: {} };
  for (const v of fn.values() as V[]) if (v.kind in ARITH) stats.before += checksOf(v).length;
  const dom = tk.std.dominators(fn);
  const facts = new Facts();
  const visit = (blk: Block): void => {
    facts.enter();
    // a block entered by exactly one edge of a branch knows the branch's condition
    const preds = blk.preds as Block[];
    if (preds.length === 1) {
      const t = preds[0].terminator as V;
      const hits = (t.edges as { block: Block }[]).map((e, i) => (e.block === blk ? i : -1)).filter(i => i >= 0);
      if (t.kind === 'br' && hits.length === 1) learn(facts, t.own[0], hits[0] === 0);
    }
    for (const v of blk.values() as V[]) {
      const rules = RULES[v.kind];
      if (!rules) continue;
      const [x, y] = v.args as V[];
      const left = checksOf(v).filter(k => {
        const gone = rules[k]?.(facts, x, y) ?? false;
        if (gone) stats.removed[k] = (stats.removed[k] ?? 0) + 1;
        return !gone;
      });
      if (left.length === checksOf(v).length) continue;
      if (left.length) v.setAttr('checks', left.join(','));
      else {
        const plain = ARITH[v.kind].plain;
        const operands = (v.args as V[]).slice(0, ARITH[v.kind].arity);
        v.replaceWith((b: AnyBuilder) => (b as AnyBuilder & Record<string, any>)[plain](...operands));
      }
    }
    for (const c of dom.children(blk) as Block[]) visit(c);
    facts.leave();
  };
  visit(fn.entry as Block);
  return stats;
}

/** the pass: every function of a module, then dce (a frame state no check uses any more goes) */
export const checkElimination = tk.seq(
  tk.pass('check-elimination').run(fn => void eliminateChecks(fn as AnyFn)),
  tk.std.dce,
);
