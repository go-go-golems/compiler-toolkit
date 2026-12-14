// basic.ts — the passes of O1 and O2, ported from the workbench (src/typed/passes.ts) onto the `typed` IR:
//
//   cfg        constant branches become jumps, jumps through empty blocks are threaded, unreachable blocks go, a block
//              is merged into its only predecessor
//   fold       operators on constants are evaluated (tk.rules: one rule per operator; a division that traps stays)
//   simplify   algebraic identities: x + 0, x * 1, x * 2^k = x << k, !(a < b) = a >= b, … (tk.rules)
//   constprop  a read whose reaching definitions all assign the same constant becomes that constant
//   dce        an assignment nobody reads, or an `eval` of a value without effect, goes
//   licm       pure trees whose locals a loop never assigns move to its preheader (one local per distinct tree)
//   lvn        the same pure tree computed twice in a block is computed once, into a new local
//   strength   x / 2^k and x % 2^k become x >> k and x & (2^k - 1) when ranges prove x >= 0
//   bce        an explicit bounds check (`br geu i, len -> trap`) goes when a branch edge every path to it takes
//              proved i < len
//   subst      a local assigned once and read once, later in the same block, is replaced by its tree
//   div-to-shift  deliberately wrong (x / 2^k = x >> k for every x): the `broken` pipeline
//
// Each keeps the tree invariants (pass.ts): new trees are built where the old ones were, trees move as wholes.

import { tk } from '@go-go-golems/compiler-toolkit';
import {
  Typed,
  binop,
  COMPARES,
  IMPURE,
  constValue,
  eraseStmt,
  isConst,
  isPure,
  isStmt,
  metaOf,
  stmtsOf,
  treeOf,
  typeOf,
  type TypedBlock,
  type TypedFn,
  type TypedModule,
  type TypedValue,
} from '../ir.ts';
import { F32_FOLDABLE, F32_OPERANDS, F32_RESULT, f32Op } from '../f32.ts';
import { fnPass, rulesPass, type TypedPass } from './pass.ts';
import {
  liveness,
  ranges,
  reaching,
  readsOf,
  ssa,
  type LiveView,
  type RangeView,
  type ReachView,
  type SsaView,
} from './analyses.ts';

// ------------------------------------------------------------------ helpers shared by the passes

/** the statement whose tree holds a value (the value itself for a statement) */
export function stmtOf(v: TypedValue): TypedValue | null {
  let x = v;
  while (!isStmt(x)) {
    if (x.uses.length !== 1) return null;
    x = x.uses[0] as TypedValue;
  }
  return x;
}
/** whether a tree may trap, call or read memory (an assignment of it cannot simply go); `result` has none */
export function hasEffect(v: TypedValue): boolean {
  if (IMPURE.has(v.kind) && v.kind !== 'result') return true;
  return (v.args as TypedValue[]).some(hasEffect);
}
/** a new local of the function (a pass's temporary); its index */
export function newLocal(f: TypedFn, name: string, type: string, madeBy: string): number {
  const ls = metaOf(f).locals;
  ls.push({ name, type, param: false, mutable: true, temp: madeBy, madeBy });
  return ls.length - 1;
}
/** the number of reads of local l in a tree */
export function countReads(v: TypedValue, l: number): number {
  let n = 0;
  for (const x of treeOf(v)) if (x.kind === 'get' && x.attrs.local === l) n++;
  return n;
}
/** the first value of a statement's tree (where something evaluated before the statement goes) */
export const treeStart = (s: TypedValue): TypedValue => treeOf(s)[0];
/** replace a branch (or any terminator) with a jump */
export function jumpInstead(t: TypedValue, to: TypedBlock): void {
  const b = t.block as TypedBlock;
  eraseStmt(t);
  (t.fn.builder(b) as any).jump(to.to());
}
const b$ = (f: TypedFn, at: TypedValue | TypedBlock) => f.builder(at as any) as any;
const isPow2 = (n: number) => n > 0 && (n & (n - 1)) === 0;
const log2 = (n: number) => 31 - Math.clz32(n);
const MIN = -2147483648;

// ------------------------------------------------------------------ cfg

function cfgBody(f: TypedFn): boolean {
  let changed = false;
  for (let again = true; again;) {
    again = false;
    // a branch on a constant, or with both arms the same and a pure condition, is a jump
    for (const b of f.blocks as TypedBlock[]) {
      const t = b.terminator as TypedValue | null;
      if (!t || t.kind !== 'br') continue;
      const c = t.args[0] as TypedValue,
        [th, el] = t.targets as TypedBlock[];
      const to = c.kind === 'const' ? (c.attrs.value ? th : el) : th === el && isPure(c) ? th : null;
      if (!to) continue;
      jumpInstead(t, to);
      again = changed = true;
    }
    // thread jumps through blocks that only jump
    const forward = new Map<TypedBlock, TypedBlock>();
    for (const b of f.blocks as TypedBlock[]) {
      const vs = b.values();
      if (vs.length === 1 && vs[0].kind === 'jump' && b !== f.entry && vs[0].targets![0] !== b)
        forward.set(b, vs[0].targets![0] as TypedBlock);
    }
    const final = (x: TypedBlock) => {
      const seen = new Set<TypedBlock>();
      while (forward.has(x) && !seen.has(x)) {
        seen.add(x);
        x = forward.get(x)!;
      }
      return x;
    };
    for (const b of f.blocks as TypedBlock[]) {
      const t = b.terminator as TypedValue | null;
      if (!t) continue;
      ((t.targets ?? []) as TypedBlock[]).forEach((x, k) => {
        const y = final(x);
        if (y !== x) {
          (t as any).setEdge(k, y.to());
          again = changed = true;
        }
      });
    }
    // blocks the entry does not reach
    const reach = new Set(tk.std.depthFirst(f as any).postorder as TypedBlock[]);
    const dead = (f.blocks as TypedBlock[]).filter(b => !reach.has(b));
    if (dead.length) {
      f.removeBlocks(dead as any);
      again = changed = true;
    }
    // a block that jumps to a block whose only predecessor it is takes that block's statements
    for (const a of f.blocks as TypedBlock[]) {
      const t = a.terminator as TypedValue | null;
      if (!t || t.kind !== 'jump') continue;
      const b = t.targets![0] as TypedBlock;
      if (b === a || b === f.entry || b.preds.length !== 1) continue;
      t.erase();
      for (const v of b.values()) v.moveTo(a as any);
      f.removeBlocks([b] as any);
      again = changed = true;
      break;
    }
  }
  return changed;
}
export const cfg = fnPass(
  'cfg',
  'control-flow cleanup: constant branches, jumps through empty blocks, unreachable blocks, merging straight-line blocks',
  cfgBody,
);

// ------------------------------------------------------------------ fold and simplify (tk.rules)

const FOLDABLE = [
  'add',
  'sub',
  'mul',
  'and',
  'or',
  'xor',
  'shl',
  'shr',
  'shru',
  'eq',
  'ne',
  'lt',
  'gt',
  'le',
  'ge',
  'ltu',
  'geu',
  'gtu',
  'leu',
  'div',
  'rem',
  'divu',
  'remu',
];
const F32_UNARY_FROM_I32 = new Set(['i2f', 'u2f', 'bits2f']); // operand an i32 constant
const F32_UNARY_FROM_F32 = new Set(['fneg', 'fabs', 'fsqrt', 'f2bits']);

export interface TypedDecision {
  value: TypedValue;
  outcome: 'folded' | 'rewritten' | 'retained';
  reason: string;
  facts: Record<string, number | string>;
}

// Only the executing module has a listener. The consumer must snapshot values while they are live.
type Listener = (decision: TypedDecision) => void;
const listeners = new WeakMap<TypedModule, Listener>();
export function observeDecisions(mod: TypedModule, listener: Listener, run: () => boolean): boolean {
  const prior = listeners.get(mod);
  listeners.set(mod, listener);
  try {
    return run();
  } finally {
    if (prior) listeners.set(mod, prior);
    else listeners.delete(mod);
  }
}

function folded(value: TypedValue, result: TypedValue): TypedValue {
  listeners.get(value.fn.module as TypedModule)?.({
    value, outcome: 'folded', reason: 'All operands are constants and evaluation is safe.',
    facts: {
      operator: value.kind, operands: (value.args as TypedValue[]).map(constValue).join(', '),
      result: constValue(result), encoding: [value, ...value.args, result].some(v => v.kind === 'fconst') ? 'f32 bits / i32' : 'i32',
    },
  });
  return result;
}

export const foldRules = (() => {
  const r = tk.rules('fold', Typed) as any;
  r.rule('eqz')
    .match('eqz(const x)')
    .to(({ x }: any, b: any, v: TypedValue) => folded(v, b.const({ value: +(x === 0) })));
  for (const k of FOLDABLE)
    r.rule(k)
      .match(`${k}(const x, const y)`)
      .when(({ x, y }: any) => {
        if (k === 'div' || k === 'rem') return y !== 0 && !(x === MIN && y === -1); // the trap stays
        if (k === 'divu' || k === 'remu') return y !== 0;
        return true;
      })
      .to(({ x, y }: any, b: any, v: TypedValue) => folded(v, b.const({ value: binop(k, x, y) })));
  const constOf = (k: string, n: number, b: any) =>
    F32_RESULT.has(k) ? b.fconst({ bits: n | 0 }) : b.const({ value: n | 0 });
  for (const k of F32_FOLDABLE) {
    if (F32_UNARY_FROM_I32.has(k) || F32_UNARY_FROM_F32.has(k))
      r.rule(k)
        .match(`${k}(${F32_UNARY_FROM_I32.has(k) ? 'const' : 'fconst'} x)`)
        .to(({ x }: any, b: any, v: TypedValue) => folded(v, constOf(k, f32Op(k, x)!, b)));
    else
      r.rule(k)
        .match(`${k}(fconst x, fconst y)`)
        .to(({ x, y }: any, b: any, v: TypedValue) => folded(v, constOf(k, f32Op(k, x, y)!, b)));
  }
  return r;
})();
export const fold = rulesPass('fold', 'constant folding: operators on constants are evaluated', foldRules);

function sameTree(a: TypedValue, b: TypedValue): boolean {
  if (a === b) return true;
  if (a.kind !== b.kind || a.args.length !== b.args.length) return false;
  for (const k of Object.keys(a.attrs)) if ((a.attrs as any)[k] !== (b.attrs as any)[k]) return false;
  return a.args.every((x, i) => sameTree(x as TypedValue, b.args[i] as TypedValue));
}
const INVERSE: Record<string, string> = {
  lt: 'ge',
  ge: 'lt',
  gt: 'le',
  le: 'gt',
  eq: 'ne',
  ne: 'eq',
  ltu: 'geu',
  geu: 'ltu',
  gtu: 'leu',
  leu: 'gtu',
};
export const simplifyRules = (() => {
  const r = tk.rules('simplify', Typed) as any;
  const zero = (b: any) => b.const({ value: 0 });
  const pure = ({ x }: any) => isPure(x);
  r.rule('add-0')
    .match('add(x, const 0)')
    .to(({ x }: any) => x);
  r.rule('0-add')
    .match('add(const 0, x)')
    .to(({ x }: any) => x);
  r.rule('sub-0')
    .match('sub(x, const 0)')
    .to(({ x }: any) => x);
  r.rule('sub-self')
    .match('sub(x, y)')
    .when(({ x, y }: any) => isPure(x) && sameTree(x, y))
    .to((_: any, b: any) => zero(b));
  r.rule('mul-1')
    .match('mul(x, const 1)')
    .to(({ x }: any) => x);
  r.rule('1-mul')
    .match('mul(const 1, x)')
    .to(({ x }: any) => x);
  r.rule('mul-0')
    .match('mul(x, const 0)')
    .when(pure)
    .to((_: any, b: any) => zero(b));
  r.rule('0-mul')
    .match('mul(const 0, x)')
    .when(pure)
    .to((_: any, b: any) => zero(b));
  r.rule('mul-pow2')
    .match('mul(x, const c)')
    .when(({ c }: any) => isPow2(c))
    .to(({ x, c }: any, b: any) => b.shl(x, b.const({ value: log2(c) })));
  r.rule('pow2-mul')
    .match('mul(const c, x)')
    .when(({ c, x }: any) => isPow2(c) && !isConst(x))
    .to(({ x, c }: any, b: any) => b.shl(x, b.const({ value: log2(c) })));
  r.rule('div-1')
    .match('div(x, const 1)')
    .to(({ x }: any) => x);
  for (const k of ['or', 'xor', 'shl', 'shr', 'shru'])
    r.rule(`${k}-0`)
      .match(`${k}(x, const 0)`)
      .to(({ x }: any) => x);
  r.rule('and-0')
    .match('and(x, const 0)')
    .when(pure)
    .to((_: any, b: any) => zero(b));
  r.rule('and-ones')
    .match('and(x, const -1)')
    .to(({ x }: any) => x);
  for (const [k, inv] of Object.entries(INVERSE))
    r.rule(`not-${k}`)
      .match(`eqz(${k}(x, y))`)
      .to(({ x, y }: any, b: any) => b[inv](x, y));
  r.rule('not-not')
    .match('eqz(eqz(x))')
    .when(({ x }: any) => COMPARES.has(x.kind))
    .to(({ x }: any) => x);
  return r;
})();
export const simplify = rulesPass(
  'simplify',
  'algebraic simplification: identities, powers of two, negated comparisons',
  simplifyRules,
);

// ------------------------------------------------------------------ constprop

export const constprop = fnPass<{ reach: ReachView }>(
  'constprop',
  'constant propagation: a read whose reaching definitions all assign the same constant becomes that constant',
  (f, _, { reach }) => {
    const locals = metaOf(f).locals;
    let changed = false;
    for (const g of f.values('get') as TypedValue[]) {
      const s = stmtOf(g);
      if (!s) continue;
      const l = g.attrs.local;
      const defs = reach.at(s, l);
      if (!defs.length) continue;
      const vals = defs.map(d =>
        typeof d === 'string'
          ? d.startsWith('init:')
            ? 0
            : null
          : isConst(d.args[0] as TypedValue)
            ? constValue(d.args[0] as TypedValue)
            : null,
      );
      if (vals.some(x => x === null) || new Set(vals).size !== 1) continue;
      const n = vals[0]!;
      g.replaceWith((b: any) => (locals[l].type === 'f32' ? b.fconst({ bits: n }) : b.const({ value: n })));
      changed = true;
    }
    return changed;
  },
  { reach: reaching },
);

// ------------------------------------------------------------------ dce

export const dce = fnPass<{ live: LiveView }>(
  'dce',
  'dead-code elimination: an assignment nobody reads, or a value computed for nothing, goes',
  (f, _, { live }) => {
    let changed = false;
    for (const b of f.blocks as TypedBlock[])
      for (const s of stmtsOf(b)) {
        if (
          (s.kind === 'set' && !live.after(s).has(s.attrs.local) && !hasEffect(s.args[0] as TypedValue)) ||
          (s.kind === 'eval' && !hasEffect(s.args[0] as TypedValue))
        ) {
          eraseStmt(s);
          changed = true;
        }
      }
    return changed;
  },
  { live: liveness },
);

// ------------------------------------------------------------------ licm

const INVARIANT = new Set([
  'get',
  'const',
  'fconst',
  'add',
  'sub',
  'mul',
  'shl',
  'shr',
  'and',
  'or',
  'xor',
  'eq',
  'ne',
  'lt',
  'gt',
  'le',
  'ge',
  'eqz',
  ...F32_OPERANDS,
  ...F32_RESULT,
  'aaddr',
]);
export const keyOf = (v: TypedValue): string =>
  `${v.kind}${JSON.stringify(v.attrs)}(${(v.args as TypedValue[]).map(keyOf).join(',')})`;

export const licm = fnPass(
  'licm',
  'loop-invariant code motion: pure trees whose locals the loop never assigns move to the preheader',
  f => {
    let changed = false;
    // outermost first: a preheader made for an inner loop is then never inside a loop still to do
    const loops = [...(tk.std.loops(f as any).all as any[])].sort((x, y) => x.depth - y.depth);
    for (const L of loops) {
      const body = L.body as TypedBlock[];
      let pre = L.preheader as TypedBlock | null;
      if (!pre) {
        const p = f.addBlock(null, { before: L.header }) as TypedBlock; // before the entry: it is the new entry
        for (const b of f.blocks as TypedBlock[]) {
          if (b === p || body.includes(b)) continue;
          const t = b.terminator as TypedValue | null;
          if (t) ((t.targets ?? []) as TypedBlock[]).forEach((x, k) => x === L.header && (t as any).setEdge(k, p.to()));
        }
        b$(f, p).jump(L.header.to());
        pre = p;
        changed = true;
      }
      const preheader = pre;
      const assigned = new Set<number>();
      for (const b of body) for (const s of stmtsOf(b)) if (s.kind === 'set') assigned.add(s.attrs.local);
      const inv = (v: TypedValue): boolean =>
        INVARIANT.has(v.kind) &&
        (v.kind === 'get' ? !assigned.has(v.attrs.local) : (v.args as TypedValue[]).every(inv));
      const hoisted = new Map<string, number>();
      const hoist = (v: TypedValue): void => {
        if (v.kind !== 'const' && v.kind !== 'fconst' && v.kind !== 'get' && inv(v)) {
          const key = keyOf(v);
          let t = hoisted.get(key);
          const fresh = t === undefined;
          if (t === undefined) hoisted.set(key, (t = newLocal(f, 'inv', typeOf(v), 'licm')));
          v.replaceUses(b$(f, v).get({ local: t }));
          if (fresh) {
            for (const x of treeOf(v)) x.moveTo(preheader as any);
            b$(f, preheader.terminator as TypedValue).set(v, { local: t });
          } else f.eraseAll(treeOf(v) as any);
          changed = true;
          return;
        }
        for (const a of v.args as TypedValue[]) hoist(a);
      };
      for (const b of body) for (const s of stmtsOf(b)) for (const a of s.args as TypedValue[]) hoist(a);
    }
    return changed;
  },
);

// ------------------------------------------------------------------ lvn

export const lvn = fnPass(
  'lvn',
  'local value numbering: the same pure tree computed twice in a block is computed once',
  f => {
    const key = (v: TypedValue): string =>
      v.kind === 'const'
        ? `#${v.attrs.value}`
        : v.kind === 'fconst'
          ? `#f${v.attrs.bits}`
          : v.kind === 'get'
            ? `@${v.attrs.local}`
            : keyOf(v);
    const size = (v: TypedValue): number => 1 + (v.args as TypedValue[]).reduce((n, a) => n + size(a), 0);
    let changed = false;
    for (const b of f.blocks as TypedBlock[]) {
      // each tree seen, by its key, with the locals it read when it was seen: a later repeat inside it becomes a
      // `get` of a new local, and the tree then reads that local instead, but its value still depends on the
      // locals its key names, so a set of one of those must forget it
      const seen = new Map<string, { tree: TypedValue; reads: ReadonlySet<number> }>();
      for (const s of stmtsOf(b)) {
        const visit = (v: TypedValue): boolean => {
          if (v.kind !== 'tuple' && v.args.length && size(v) >= 3 && isPure(v)) {
            const k = key(v),
              first = seen.get(k)?.tree;
            if (first && first !== v) {
              // the first occurrence goes into a new local just before its statement; both read the local
              const t = newLocal(f, 'vn', typeOf(first), 'lvn');
              const S1 = stmtOf(first)!;
              first.replaceUses(b$(f, first).get({ local: t }));
              v.replaceUses(b$(f, v).get({ local: t }));
              f.eraseAll(treeOf(v) as any);
              // S1's tree no longer holds first's: first's goes in front of it, then the set
              const at = treeStart(S1);
              for (const x of treeOf(first)) x.moveTo(b as any, { before: at });
              b$(f, at).set(first, { local: t });
              seen.delete(k);
              changed = true;
              return true;
            }
            if (!first) seen.set(k, { tree: v, reads: readsOf(v) });
          }
          return (v.args as TypedValue[]).some(visit);
        };
        for (const a of s.args as TypedValue[]) if (visit(a)) break;
        if (s.kind === 'set') for (const [k, e] of [...seen]) if (e.reads.has(s.attrs.local)) seen.delete(k);
      }
    }
    return changed;
  },
);

// ------------------------------------------------------------------ strength

export const strength = fnPass<{ R: RangeView }>(
  'strength',
  'strength reduction with proof: x / 2^k and x % 2^k become shifts and masks when ranges prove x >= 0',
  (f, _, { R }) => {
    let changed = false;
    for (const v of f.values() as TypedValue[]) {
      if (v.erased || (v.kind !== 'div' && v.kind !== 'rem')) continue;
      const [x, c] = v.args as TypedValue[];
      if (c.kind !== 'const' || !isPow2(c.attrs.value)) continue;
      const s = stmtOf(v);
      if (!s) continue;
      const [min, max] = R.of(s, x);
      const legal = min >= 0;
      listeners.get(f.module as TypedModule)?.({
        value: v, outcome: legal ? 'rewritten' : 'retained',
        reason: legal
          ? 'The dividend is nonnegative and the divisor is a power of two.'
          : 'A negative dividend is possible. Signed division truncates toward zero and its remainder can be negative.',
        facts: { operator: v.kind, min, max, divisor: c.attrs.value, proposed: v.kind === 'div' ? 'shift' : 'mask' },
      });
      if (!legal) continue;
      const k = c.attrs.value,
        div = v.kind === 'div';
      v.replaceWith((b: any) => (div ? b.shr(x, b.const({ value: log2(k) })) : b.and(x, b.const({ value: k - 1 }))));
      c.erase();
      changed = true;
    }
    return changed;
  },
  { R: ranges },
);

export const divToShift = fnPass(
  'div-to-shift',
  'deliberately wrong: x / 2^k becomes x >> k with no proof that x >= 0',
  f => {
    let changed = false;
    for (const v of f.values('div') as TypedValue[]) {
      const [x, c] = v.args as TypedValue[];
      if (c.kind !== 'const' || !isPow2(c.attrs.value)) continue;
      const k = c.attrs.value;
      v.replaceWith((b: any) => b.shr(x, b.const({ value: log2(k) })));
      c.erase();
      changed = true;
    }
    return changed;
  },
);

// ------------------------------------------------------------------ bce

/**
 * A bounds check goes when a branch proved `i < len` on an edge that every path to the check takes, on the same values
 * (the same SSA names, followed through copies), and ranges prove i >= 0 at that branch. Two forms of check:
 *
 * - `br (geu i, load buf) -> trap block`, the workbench's form (its default front end expands a checked address into
 *   it): the branch becomes a jump to the other arm;
 * - `caddr buf, i`, the checked address of this port's front end (the workbench's tape front end keeps it too): it
 *   becomes the unchecked address `buf + (i << 1)`, a pure tree that licm, lvn and subst may then move.
 *
 * An addition of this port: a check against a constant (`geu i, const N`, a frame array's) goes when ranges alone
 * prove 0 <= i < N there.
 */
export const bce = fnPass<{ S: SsaView; R: RangeView }>(
  'bce',
  'bounds-check elimination: a check i >=u len goes when a dominating branch proved i < len and ranges prove i >= 0',
  (f, _, { S, R }) => {
    const nameOf = (v: TypedValue): string | undefined => {
      if (v.kind !== 'get') return undefined;
      for (let name = S.uses.get(v); name;) {
        const d = S.names.get(name)!;
        if (d.kind !== 'set') return name;
        const dv = d.stmt!.args[0] as TypedValue;
        if (dv.kind !== 'get') return name; // not a copy: the name is the value
        name = S.uses.get(dv);
      }
      return undefined;
    };
    const isLength = (v: TypedValue) => v.kind === 'load' && v.attrs.offset === 0 && v.args[0].kind === 'get';
    /**
     * Whether the edge from block d through its branch t's target k dominates b: every path from the entry to b takes
     * it. Its target dominating b is not enough, since the branch's other arm can lead into that target too (after
     * cfg, `if (i < n) {} else {…}` joins at the true arm's target). So the other arm must not go to the same block,
     * and every other way into the target must come from a block it dominates (a loop back to it): the first entry
     * into the target is then through the edge, and a later one keeps the same SSA names unless a phi there renames
     * them (and then `nameOf` no longer matches).
     */
    const edgeDominates = (d: TypedBlock, t: TypedValue, k: number, b: TypedBlock): boolean => {
      const targets = t.targets as TypedBlock[],
        to = targets[k];
      if (to === f.entry || !S.dominates(to, b) || targets.some((x, j) => j !== k && x === to)) return false;
      return (to.preds as TypedBlock[]).every(p => p === d || !S.idom.has(p) || S.dominates(to, p));
    };
    /** whether a branch dominating block b proved idx < length(buf), with idx >= 0, on an edge that dominates b */
    const proven = (b: TypedBlock, idx: string, buf: string): boolean => {
      for (let d = S.idom.get(b) ?? null; d; d = S.idom.get(d) ?? null) {
        const t = d.terminator as TypedValue | null;
        if (!t || t.kind !== 'br') continue;
        let cond = t.args[0] as TypedValue,
          onTrue = true;
        if (cond.kind === 'eqz') {
          cond = cond.args[0] as TypedValue;
          onTrue = false;
        }
        if (cond.kind === 'ge') onTrue = !onTrue;
        else if (cond.kind !== 'lt') continue;
        if (!edgeDominates(d, t, onTrue ? 0 : 1, b)) continue;
        const [x, l2] = cond.args as TypedValue[];
        // the branch reads the index itself, so the interval of its local there is the interval of what it tested
        if (x.kind !== 'get' || !isLength(l2)) continue;
        if (nameOf(x) !== idx || nameOf(l2.args[0] as TypedValue) !== buf) continue;
        if (R.at(t, x.attrs.local)[0] < 0) continue;
        return true;
      }
      return false;
    };
    let changed = false;
    for (const b of [...(f.blocks as TypedBlock[])]) {
      const last = b.terminator as TypedValue | null;
      if (!last || last.kind !== 'br') continue;
      const c = last.args[0] as TypedValue;
      if (c.kind !== 'geu') continue;
      const [ix, len] = c.args as TypedValue[];
      const [trapB, okB] = last.targets as TypedBlock[];
      if (trapB.values()[0]?.kind !== 'trap') continue;
      if (len.kind === 'const') {
        const r = R.of(last, ix);
        if (r[0] >= 0 && r[1] < len.attrs.value) {
          jumpInstead(last, okB);
          changed = true;
        }
        continue;
      }
      if (!isLength(len)) continue;
      const idx = nameOf(ix),
        buf = nameOf(len.args[0] as TypedValue);
      if (idx !== undefined && buf !== undefined && proven(b, idx, buf)) {
        jumpInstead(last, okB);
        changed = true;
      }
    }
    for (const v of f.values('caddr') as TypedValue[]) {
      const [r, p] = v.args as TypedValue[];
      const idx = nameOf(p),
        buf = nameOf(r);
      if (idx === undefined || buf === undefined || !proven(v.block as TypedBlock, idx, buf)) continue;
      v.replaceWith((bb: any) => bb.add(r, bb.shl(p, bb.const({ value: 1 }))));
      changed = true;
    }
    return changed;
  },
  { S: ssa, R: ranges },
);

// ------------------------------------------------------------------ subst

const NOT_MOVABLE = new Set(['call', 'result', 'div', 'rem', 'divu', 'remu', 'caddr']);
const readsMemoryOnly = (v: TypedValue): boolean =>
  !NOT_MOVABLE.has(v.kind) && (v.args as TypedValue[]).every(readsMemoryOnly);
const calls = (v: TypedValue): boolean => v.kind === 'call' || (v.args as TypedValue[]).some(calls);

/**
 * Forward substitution: a local assigned once (in the whole function), whose only read is in a later statement of
 * the same block, not live after it, gets its tree moved into the read. With `loads`, a tree that also reads memory
 * moves when no store, zero or call lies between (subst-mem). One per block per run: liveness changed.
 */
export function substBody(f: TypedFn, loads: boolean, live: LiveView): boolean {
  const locals = metaOf(f).locals;
  const defCount = new Map<number, number>();
  for (const s of f.values('set') as TypedValue[]) defCount.set(s.attrs.local, (defCount.get(s.attrs.local) ?? 0) + 1);
  let changed = false;
  for (const b of f.blocks as TypedBlock[]) {
    const ss = stmtsOf(b);
    for (let i = 0; i < ss.length; i++) {
      const d = ss[i];
      if (d.kind !== 'set') continue;
      const L = d.attrs.local;
      if (defCount.get(L) !== 1 || locals[L].param) continue;
      const dv = d.args[0] as TypedValue;
      const pure = isPure(dv);
      if (!pure && !(loads && readsMemoryOnly(dv))) continue;
      const operands = readsOf(dv);
      let users = 0,
        user: TypedValue | null = null,
        blocked = false,
        written = false;
      for (let j = i + 1; j < ss.length; j++) {
        const s = ss[j];
        const n = (s.args as TypedValue[]).reduce((m, v) => m + countReads(v, L), 0);
        if (n) {
          users += n;
          if (!user) user = s;
          else break;
        } else if (!user && (s.kind === 'store' || s.kind === 'zero' || (s.args as TypedValue[]).some(calls)))
          written = true;
        if (s.kind === 'set' && (operands.has(s.attrs.local) || s.attrs.local === L)) {
          if (!user) blocked = true;
          break;
        }
      }
      if (blocked || users !== 1 || !user || live.after(user).has(L)) continue;
      if (!pure && (written || (user.args as TypedValue[]).some(calls))) continue;
      const g = treeOf(user).find(x => x.kind === 'get' && x.attrs.local === L)!;
      for (const x of treeOf(dv)) x.moveTo(b as any, { before: g });
      g.replaceWith(dv);
      d.erase();
      changed = true;
      break;
    }
  }
  return changed;
}
export const subst = fnPass<{ live: LiveView }>(
  'subst',
  'forward substitution: a temporary assigned a pure value and read once in the same block is replaced by the value',
  (f, _, { live }) => substBody(f, false, live),
  { live: liveness },
);

export const O2_PASSES: TypedPass[] = [
  cfg,
  fold,
  simplify,
  constprop,
  dce,
  licm,
  lvn,
  strength,
  bce,
  subst,
  divToShift,
];
