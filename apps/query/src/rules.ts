// rules.ts — the logical rewrites, R1 to R9, and the passes that apply them.
//
//   normalize        R7, R1   fold predicates, drop TRUE selections, split conjunctions into selections
//   push-selections  R2–R6    selections towards the leaves: below joins, aggregates, projections and sorts, or into
//                             the join whose both sides they read
//   prune-columns    R8       scans produce only the columns read above them
//   remove-distinct  R9       a DISTINCT over a grouping that keeps its grouping columns is removed
//
// R1–R7 and R9 are toolkit rules (`tk.rules`) over the logical IR, driven greedily by a rules pass until none fires.
// Their patterns name the values they read with as-patterns: `s@select(j@join(E, F))` binds the selection, its join
// and the join's inputs. R8 is not a local rewrite (what a scan may drop depends on everything above it), so it is a
// `.run` pass that walks the plan from the root.
//
// A rule keeps the ids of the operators it moves: the replacement is named after the value it stands for, and an
// operator a rule creates gets an id minted from the one it came from (`n4` gives `n4.1`, then `n4.2`). A rule that
// rebuilds an inner operator of its pattern (the join below a pushed selection) records it as the new operator's
// origin (`b.origin(j)`), so a trace of the join leads to its JOIN … ON and the selection's to its WHERE.
//
// Side conditions beyond the textbook's: the evaluator's errors are strict (every operator evaluates its expressions
// on every row it is defined on), so a rule that changes the rows an expression is evaluated on requires that
// expression to be safe (no arithmetic: nothing else raises); R4 also requires a non-empty grouping (an aggregate
// without grouping columns gives one row even for an empty input) and aggregates that cannot raise.
import { tk } from '@go-go-golems/compiler-toolkit';
import type { Catalog, ColumnId, Expr } from './model.ts';
import { canonical, conjunction, conjuncts, fold, reads, safe, substitute } from './expr.ts';
import { Logical, catalogOf } from './logical.ts';
import type { LogicalFn, LogicalValue } from './logical.ts';
import { postorder, root } from './plan.ts';

// ---------- what a rule reads: columns, nullability, fresh ids ----------

/** The column ids an operator produces. */
export function columnsOf(v: LogicalValue): ColumnId[] {
  const a = v.attrs;
  switch (v.kind) {
    case 'scan':
      return a.columns.map((c: string) => `${a.alias}.${c}`);
    case 'project':
      return a.exprs.map((x: { id: string }) => x.id);
    case 'aggregate':
      return [...a.group, ...a.aggs.map((g: { id: string }) => g.id)];
    case 'join':
      return [...columnsOf(v.args[0]), ...columnsOf(v.args[1])];
    default:
      return columnsOf(v.args[0]);
  }
}

/** Whether column `id` is a NOT NULL column of a scan below `v`, reached through operators that pass rows through. */
export function notNullColumn(v: LogicalValue, id: ColumnId, catalog: Catalog): boolean {
  if (v.is('scan')) {
    const name = (v.columns as string[]).find(c => `${v.alias}.${c}` === id);
    const column = name === undefined ? undefined : catalog.tables[v.table]?.columns.find(c => c.name === name);
    return column !== undefined && !column.nullable;
  }
  if (v.kind === 'project' || v.kind === 'aggregate') return false;
  return v.args.some(i => notNullColumn(i, id, catalog));
}
const notNullBelow = (input: LogicalValue) => (id: ColumnId) => notNullColumn(input, id, catalogOf(input.fn.module!));
const subset = (xs: Iterable<string>, of: readonly string[]) => [...xs].every(x => of.includes(x));

/** The ids taken in a function while a rewrite pass runs on it: those it had, and those minted since. */
const taken = new WeakMap<object, Set<string>>();
/** An id not yet used in the function, minted from `base`: `base.1`, `base.2`, … */
export function fresh(fn: LogicalFn, base: string): string {
  let used = taken.get(fn);
  if (!used) taken.set(fn, (used = new Set(fn.values().flatMap(v => (v.name ? [v.name] : [])))));
  let k = 1;
  while (used.has(`${base}.${k}`)) k++;
  used.add(`${base}.${k}`);
  return `${base}.${k}`;
}
const name = (v: LogicalValue) => v.name!;

// ---------- the rules ----------

/** R7 and R1: folding predicates, dropping TRUE selections, splitting conjunctions (in that order of precedence). */
export const normalizeRules = tk
  .rules('normalize', Logical)
  // R7: σ_p(E) → σ_{fold p}(E), when folding changes p
  .rule('fold-predicates')
  .match('s@select(E)')
  .when(({ s, E }) => canonical(fold(s.pred, notNullBelow(E))) !== canonical(s.pred))
  .to(({ s, E }, b) => b.select(E, { pred: fold(s.pred, notNullBelow(E)) }).named(name(s)))
  // R7: σ_TRUE(E) → E
  .rule('drop-true-selection')
  .match('s@select(E)')
  .when(({ s }) => s.pred.kind === 'lit' && s.pred.value === true)
  .to(({ E }) => E)
  // R1: σ_{p AND q}(E) → σ_p(σ_q(E)), p the first safe conjunct (it is evaluated on fewer rows), q the others
  .rule('split-conjunction')
  .match('s@select(E)')
  .when(({ s }) => {
    const cs = conjuncts(s.pred);
    return cs.length >= 2 && cs.some(safe);
  })
  .to(({ s, E }, b) => {
    const cs = conjuncts(s.pred);
    const i = cs.findIndex(safe);
    const inner = b.select(E, { pred: conjunction(cs.filter((_, j) => j !== i)) }).named(fresh(s.fn, name(s)));
    return b.select(inner, { pred: cs[i] }).named(name(s));
  });

/** R2–R6: a selection moves below a join (to the side it reads), into a join, below an aggregate, a projection, a sort. */
export const pushRules = tk
  .rules('push', Logical)
  // R2: σ_p(E ⋈_c F) → σ_p(E) ⋈_c F when p reads only E's columns; p and c safe
  .rule('push-selection-join-left')
  .match('s@select(j@join(E, F))')
  .when(({ s, j, E }) => subset(reads(s.pred), columnsOf(E)) && safe(s.pred) && safe(j.cond))
  .to(({ s, j, E, F }, b) => {
    const pushed = b.origin(s).select(E, { pred: s.pred }).named(name(s));
    return b.origin(j).join(pushed, F, { cond: j.cond }).named(name(j));
  })
  // R2, mirrored: σ_p(E ⋈_c F) → E ⋈_c σ_p(F) when p reads only F's columns
  .rule('push-selection-join-right')
  .match('s@select(j@join(E, F))')
  .when(({ s, j, F }) => subset(reads(s.pred), columnsOf(F)) && safe(s.pred) && safe(j.cond))
  .to(({ s, j, E, F }, b) => {
    const pushed = b.origin(s).select(F, { pred: s.pred }).named(name(s));
    return b.origin(j).join(E, pushed, { cond: j.cond }).named(name(j));
  })
  // R3: σ_p(E ⋈_c F) → E ⋈_{c AND p} F; p safe (it is evaluated on every pair); after R2, it takes the selections
  // that read both sides
  .rule('selection-into-join')
  .match('s@select(j@join(E, F))')
  .when(({ s }) => safe(s.pred))
  .to(({ s, j, E, F }, b) =>
    b
      .origin(j, s)
      .join(E, F, { cond: conjunction([...conjuncts(j.cond), ...conjuncts(s.pred)]) })
      .named(name(j)),
  )
  // R4: σ_p(γ_{G;A}(E)) → γ_{G;A}(σ_p(E)) when p reads only G, G is not empty, no aggregate can raise, p safe
  .rule('push-selection-aggregate')
  .match('s@select(g@aggregate(E))')
  .when(
    ({ s, g }) =>
      subset(reads(s.pred), g.group) &&
      g.group.length > 0 &&
      g.aggs.every((a: { fn: string; arg?: Expr }) => a.fn !== 'sum' && a.fn !== 'avg' && (!a.arg || safe(a.arg))) &&
      safe(s.pred),
  )
  .to(({ s, g, E }, b) => {
    const pushed = b.origin(s).select(E, { pred: s.pred }).named(name(s));
    return b.origin(g).aggregate(pushed, { group: g.group, aggs: g.aggs }).named(name(g));
  })
  // R5: σ_p(π_X(E)) → π_X(σ_{p[X]}(E)); p and X's expressions safe
  .rule('push-selection-project')
  .match('s@select(p@project(E))')
  .when(({ s, p }) => safe(s.pred) && p.exprs.every((x: { expr: Expr }) => safe(x.expr)))
  .to(({ s, p, E }, b) => {
    const pred = substitute(s.pred, new Map(p.exprs.map((x: { id: string; expr: Expr }) => [x.id, x.expr])));
    const pushed = b.origin(s).select(E, { pred }).named(name(s));
    return b.origin(p).project(pushed, { exprs: p.exprs }).named(name(p));
  })
  // R6: σ_p(τ_K(E)) → τ_K(σ_p(E)); p and the keys safe (a stable sort of a filtered list is the filtered sorted list)
  .rule('push-selection-sort')
  .match('s@select(t@sort(E))')
  .when(({ s, t }) => safe(s.pred) && t.keys.every((k: { expr: Expr }) => safe(k.expr)))
  .to(({ s, t, E }, b) => {
    const pushed = b.origin(s).select(E, { pred: s.pred }).named(name(s));
    return b.origin(t).sort(pushed, { keys: t.keys }).named(name(t));
  });

/** R9: an aggregate's rows are distinct on its grouping columns, so a DISTINCT over it, or over a projection that keeps
 * every grouping column, is the identity. */
export const distinctRules = tk
  .rules('distinct', Logical)
  .rule('remove-distinct')
  .match('d@distinct(g@aggregate(E))')
  .to(({ g }) => g)
  .rule('remove-distinct-project')
  .match('d@distinct(p@project(g@aggregate(E)))')
  .when(({ p, g }) =>
    g.group.every((c: string) => p.exprs.some((x: { expr: Expr }) => x.expr.kind === 'col' && x.expr.id === c)),
  )
  .to(({ p }) => p);

// ---------- passes ----------

/**
 * The operators of each query in post-order (inputs first, left before right): a rule inserts what it builds before
 * the value it replaces, and `module.run` evaluates a block in order, which decides which error, and how much counted
 * work, a failing query reports.
 */
export const sequence = tk
  .pass('sequence')
  .doc({ summary: 'order each query block in post-order from its root' })
  .run(fn => {
    const order = postorder(root<LogicalValue>(fn));
    const ret = fn.entry.terminator!;
    if (order.every((v, i) => fn.entry.values()[i] === v)) return;
    for (const v of order) v.moveTo(fn.entry, { before: ret });
  });

/** A pass of rules driven to a fixpoint, then dead operators erased; ids minted per application. */
function rewrite(name: string, about: string, ...sets: (typeof normalizeRules)[]) {
  const rules = tk.pass(name).rules(...sets);
  return tk
    .pass(name)
    .doc({ summary: about })
    .run(fn => {
      taken.delete(fn);
      rules.applyTo(fn);
      taken.delete(fn);
      tk.std.dce.applyTo(fn);
    });
}

export const normalize = rewrite('normalize', 'fold predicates and split conjunctions (R7, R1)', normalizeRules);
export const pushSelections = rewrite(
  'push-selections',
  'push selections below joins, aggregates, projections and sorts (R2–R6)',
  pushRules,
);
export const removeDistinct = rewrite('remove-distinct', 'remove DISTINCT over a grouping (R9)', distinctRules);

/** R8: every scan keeps only the columns read above it; every column below a DISTINCT is read. */
export const pruneColumns = tk
  .pass('prune-columns')
  .doc({ summary: 'prune unread scan columns (R8)' })
  .run(fn => {
    const out = new Set(((fn.meta.output ?? []) as { id: string }[]).map(c => c.id));
    (function visit(v: LogicalValue, needed: ReadonlySet<ColumnId>): void {
      const a = v.attrs;
      const plus = (...es: readonly Expr[]) => {
        const s = new Set(needed);
        for (const e of es) reads(e, s);
        return s;
      };
      let below: ReadonlySet<ColumnId>;
      switch (v.kind) {
        case 'scan': {
          const columns = (a.columns as string[]).filter(c => needed.has(`${a.alias}.${c}`));
          if (columns.length !== a.columns.length) v.setAttr('columns', columns);
          return;
        }
        case 'select':
          below = plus(a.pred);
          break;
        case 'join':
          below = plus(a.cond);
          break;
        case 'project':
          below = new Set(a.exprs.flatMap((x: { expr: Expr }) => [...reads(x.expr)]));
          break;
        case 'aggregate':
          below = new Set([...a.group, ...a.aggs.flatMap((g: { arg?: Expr }) => (g.arg ? [...reads(g.arg)] : []))]);
          break;
        case 'distinct':
          below = new Set(columnsOf(v.args[0]));
          break;
        case 'sort':
          below = plus(...a.keys.map((k: { expr: Expr }) => k.expr));
          break;
        default:
          below = needed;
      }
      for (const input of v.args) visit(input, below);
    })(root<LogicalValue>(fn), out);
  });

/** The four rewrite passes in the order the optimizer runs them, then the post-order of every block. */
export const rewrites = tk.seq(normalize, pushSelections, pruneColumns, removeDistinct, sequence);
