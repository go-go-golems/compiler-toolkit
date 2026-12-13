// lower.ts — logical to physical. A planner decides an operator for every join and aggregate of a query and records
// it in the side table `operator` (a toolkit attr: the logical IR is not changed, and a clone of the module copies
// the decisions with it); the lowering (`tk.lower`) then builds each physical operator from its logical one:
//   scan → seqscan, select → filter, distinct → hashdistinct; project, sort and limit keep their kind;
//   join → nljoin, hashjoin or mergejoin, the condition split into equality keys and a residual;
//   aggregate → hashagg or sortagg.
// A merge join needs both inputs sorted on its keys and a sort aggregate its input sorted on the grouping columns:
// when the input does not have that order (`hasOrder`), the lowering inserts an enforcer sort, named
// `<consumer>.sort.<input>`.
import { tk } from '@go-go-golems/compiler-toolkit';
import { Logical, catalogOf } from './logical.ts';
import type { LogicalFn, LogicalModule, LogicalValue } from './logical.ts';
import type { Expr } from './model.ts';
import { Physical, groupKeys, hasOrder } from './physical.ts';
import type { PhysicalModule, PhysicalValue } from './physical.ts';
import { idOf, root, shapes } from './plan.ts';
import { splitJoin } from './planning.ts';
import { fixedChoice, physicalChoice } from './planner.ts';
import type { OperatorChoice, PhysicalChoice } from './planner.ts';

/** The physical operator decided for a logical join or aggregate. */
export const operator = tk.attr<OperatorChoice>('physical-operator');

/** The shapes (column types) of a logical query's operators: an analysis, cached by revision. */
export const logicalShapes = tk.analysis('shapes', (fn: LogicalFn) => shapes(root(fn), catalogOf(fn.module!)));

export type PlannerName = 'naive' | 'rule' | 'cost';
const planners: Readonly<Record<PlannerName, (fn: LogicalFn) => PhysicalChoice>> = {
  naive: fn => fixedChoice(fn, false),
  rule: fn => fixedChoice(fn, true),
  cost: physicalChoice,
};
/** A planner as a pass: it decides the operator of every join and aggregate of each query. */
export const plan = (name: PlannerName) =>
  tk
    .pass(`plan-${name}`)
    .doc({ summary: `decide the physical operators (${name})` })
    .run(fn => {
      for (const [v, op] of planners[name](fn as LogicalFn)) operator.set(v, op);
    });

const decided = (v: LogicalValue): OperatorChoice => {
  const c = operator.get(v);
  if (!c) throw new Error(`lower: no physical operator decided for ${v.fn.name}/${idOf(v)} (run a planner first)`);
  return c;
};

/** An enforcer sort on `keys` below `consumer` when `input` does not have that order. */
function enforce(b: any, consumer: LogicalValue, input: PhysicalValue, keys: readonly Expr[], taken: Set<string>): PhysicalValue {
  if (hasOrder(input, keys)) return input;
  let id = `${idOf(consumer)}.sort.${input.name}`;
  while (taken.has(id)) id += '.';
  taken.add(id);
  return b.sort(input, { keys: keys.map(expr => ({ expr, desc: false })), enforcer: true }).named(id);
}

const lowering = (taken: Set<string>) =>
  tk
    .lower(Logical, Physical, 'lower')
    .op('scan', (v, b) => b.seqscan({ table: v.attrs.table, alias: v.attrs.alias, columns: v.attrs.columns }))
    .op('select', (v, b, [x]) => b.filter(x, { pred: v.attrs.pred }))
    .op('project', (v, b, [x]) => b.project(x, { exprs: v.attrs.exprs }))
    .op('distinct', (_, b, [x]) => b.hashdistinct(x))
    .op('sort', (v, b, [x]) => b.sort(x, { keys: v.attrs.keys }))
    .op('limit', (v, b, [x]) => b.limit(x, { count: v.attrs.count }))
    .op('join', (v, b, [l, r]) => {
      const c = decided(v);
      if (c.op === 'nljoin') return b.nljoin(l, r, { cond: v.attrs.cond });
      const s = v.fn.get(logicalShapes);
      const { keys, residual } = splitJoin(v.attrs.cond, s.get(v.args[0])!.types, s.get(v.args[1])!.types);
      if (!keys.length) throw new Error(`lower: ${v.fn.name}/${idOf(v)} has no equality key for a ${c.op}`);
      const terms = { keys, ...(residual ? { residual } : {}) };
      if (c.op === 'hashjoin') return b.hashjoin(l, r, { ...terms, build: c.build });
      if (c.op !== 'mergejoin') throw new Error(`lower: ${c.op} does not implement a join`);
      const left = enforce(b, v, l, keys.map(k => k[0]), taken);
      const right = enforce(b, v, r, keys.map(k => k[1]), taken);
      return b.mergejoin(left, right, terms);
    })
    .op('aggregate', (v, b, [x]) => {
      const c = decided(v);
      const attrs = { group: v.attrs.group, aggs: v.attrs.aggs };
      if (c.op === 'hashagg') return b.hashagg(x, attrs);
      if (c.op !== 'sortagg') throw new Error(`lower: ${c.op} does not implement an aggregate`);
      return b.sortagg(enforce(b, v, x, groupKeys(v.attrs.group), taken), attrs);
    });

/** The physical module of a logical one whose operators are decided; the catalog and each query's output carry over. */
export function lower(mod: LogicalModule): PhysicalModule {
  const taken = new Set(mod.fns.flatMap(f => f.values().flatMap(v => (v.name ? [v.name] : []))));
  const out = lowering(taken).run(mod);
  Object.assign(out.meta, mod.meta);
  for (const f of mod.fns) Object.assign(out.fn(f.name).meta, f.meta);
  return out;
}
