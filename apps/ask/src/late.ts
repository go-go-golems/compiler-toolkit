// late.ts — the passes that save calls. The binder has put every question directly below the operator that needs its
// answer. What is left to win lies in the operators around it:
//
//   smallest     MIN or MAX over a slow condition: in sorted order, the first row that passes is the answer
//   sort first   a sort moves below conditions that have to ask, so that rows are asked about in their final order
//   ties         if the first sort keys are free, the slow ones matter only for rows that can still be among the first
//   seats        a limit or a distinct reaches down to the first question: a row asks only while it can still matter
//
// None of them changes the rows of the result. `smallest` can change the order of groups, which SQL leaves open.
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder } from '@go-go-golems/compiler-toolkit';
import { reads } from './expr.ts';
import type { Agg, Expr, SortKey } from './model.ts';
import { columnsOf, plan } from './plan.ts';
import type { Keyed, PlanFn, PlanValue, Seats } from './plan.ts';

const input = (v: PlanValue) => v.args[0] as PlanValue;
/** The builder, for an operator that stands for `v`: it comes from the same place in the text. */
const as = <B extends AnyBuilder>(b: B, v: PlanValue): B => b.origin(v).loc(v.loc?.where ?? null, v.loc?.text) as B;
/** The answers a plan asks for, by column. */
const answers = (fn: PlanFn) => new Set(fn.values('ask').map(a => a.attrs.as as string));
const readsAny = (exprs: readonly Expr[], ids: ReadonlySet<string>) => exprs.some(e => [...reads(e)].some(id => ids.has(id)));

/** A name for a new object that nothing in this plan has. */
function fresh(fn: PlanFn, letter: string): string {
  const used = new Set(fn.values().flatMap(v => (v.attrs.seats ? [v.attrs.seats.id] : v.is('distinct') ? v.keys.map((k: Keyed) => k.id.split('.')[0]) : [])));
  let i = 1;
  while (used.has(letter + i)) i++;
  return letter + i;
}
/**
 * The first question a row meets on its way up to `v`, if nothing on the way needs all rows at once. `canFail`: a
 * condition after it can rule the row out, so the question may have been for nothing. A limit looks past a distinct
 * and another limit below it. A distinct does not look past a limit: which rows that one lets through depends on all.
 */
function firstQuestion(v: PlanValue): { ask: PlanValue; canFail: boolean } | null {
  let ask: PlanValue | null = null, condition = false, canFail = false;
  for (let x = input(v); ; x = input(x)) {
    if (x.is('ask')) {
      ask = x;
      canFail ||= condition;
    } else if (x.is('filter') || (x.is('join') && x.single) || (v.is('limit') && (x.is('distinct') || x.is('take')))) condition = true;
    else if (!x.is('seats')) return ask && { ask, canFail };
  }
}

export const smallest = tk
  .pass('smallest')
  .doc({ summary: 'Find MIN and MAX over a slow condition as the first row that passes in sorted order.' })
  .run(f => {
    const fn = f as PlanFn, nullable = new Set<string>(fn.meta.nullable);
    for (const g of fn.values('group')) {
      const [a] = g.aggs as Agg[], keys = (g.keys as Keyed[]).map(k => k.expr);
      if (g.aggs.length !== 1 || (a.fn !== 'min' && a.fn !== 'max') || a.arg?.kind !== 'col') continue;
      // MIN passes over NULL, which a first row would not do
      const { id } = a.arg, canBeNull = !id.includes('.') || nullable.has(id) || nullable.has(id.split('.')[0]);
      if (canBeNull || !firstQuestion(g)?.canFail || readsAny([a.arg, ...keys], answers(fn))) continue;
      const b = as(fn.builder(g), g), order: SortKey[] = [{ expr: a.arg, desc: a.fn === 'max' }];
      const sorted = b.sort(input(g), { keys: order }), d = fresh(fn, 'd');
      g.setArg(0, keys.length ? b.distinct(sorted, { keys: keys.map((expr, i): Keyed => ({ id: `${d}.${i}`, expr })) }) : b.limit(sorted, { count: 1, skip: 0 }));
    }
  });

/** A sort below conditions that ask, and below questions it does not read the answer of. */
export const sortFirst = tk.pass('sort first')
  .doc({ summary: 'Move a sort below conditions that have to ask, so that rows are asked about in their final order.' })
  .rules(tk.rules('sort first', plan)
    .rule('below-condition').match('s@sort(f@filter(E))')
    .when(({ s, f }) => readsAny([f.where], answers(s.fn)))
    .to(({ s, f, E }, b) => {
      const sorted = as(b, s).sort(E, { keys: s.keys });
      return as(b, f).filter(sorted, { where: f.where });
    })
    .rule('below-question').match('s@sort(a@ask(E))')
    .when(({ s, a }) => !readsAny(s.keys.map((k: SortKey) => k.expr), new Set([a.attrs.as])))
    .to(({ s, a, E }, b) => {
      const sorted = as(b, s).sort(E, { keys: s.keys });
      return as(b, a).ask(sorted, a.attrs);
    }));

export const ties = tk
  .pass('ties')
  .doc({ summary: 'Ask for slow sort keys only where the free ones before them leave a tie.' })
  .run(f => {
    const fn = f as PlanFn, slow = answers(fn);
    for (const l of fn.values('limit')) {
      const s = input(l);
      if (!s.is('sort') || !input(s).is('ask') || !l.count || l.count > 1e9) continue;
      const free = (s.keys as SortKey[]).findIndex(k => readsAny([k.expr], slow));
      let low = input(s);
      while (input(low).is('ask')) low = input(low);
      if (free < 1) continue;
      const keys = (s.keys as SortKey[]).slice(0, free), b = as(fn.builder(low), l);
      low.setArg(0, b.limit(b.sort(input(low), { keys }), { count: l.count + l.skip, skip: 0, ties: keys.map(k => k.expr) }));
    }
  });

export const seats = tk
  .pass('seats')
  .doc({ summary: 'Let a row ask only while a limit or a distinct above can still use it.' })
  .run(f => {
    const fn = f as PlanFn;
    for (const v of fn.values()) {
      if (!v.is('distinct') && !(v.is('limit') && v.count && !v.ties)) continue;
      const first = firstQuestion(v), keys: readonly Keyed[] = v.is('distinct') ? v.keys : [];
      // a row has to know its key before it asks
      const known = first && new Set(columnsOf(input(first.ask)));
      if (!first?.canFail || keys.some(k => [...reads(k.expr)].some(id => !known!.has(id)))) continue;
      const skip: number = v.is('limit') ? v.skip : 0;
      const s: Seats = { id: fresh(fn, 's'), count: v.is('limit') ? v.count + skip : 1, keys };
      first.ask.setArg(0, as(fn.builder(first.ask), v).seats(input(first.ask), { seats: s }));
      v.replaceWith(b => as(b, v).take(input(v), { seats: s, skip }));
    }
  });

export const late = tk.pipeline('late', plan)
  .doc({ summary: 'Ask less: smallest, sort first, ties, seats.' })
  .step('smallest', smallest).step('sort first', sortFirst).step('ties', ties).step('seats', seats).step('clean up', tk.std.dce)
  .seal();
