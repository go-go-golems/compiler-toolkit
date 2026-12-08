// plan.ts — reading a plan, logical or physical, as a tree: its operators from the root in post-order, and each
// operator's inputs. The toolkit holds a query as a block of values; the plan is the tree of values the block's
// `ret` reaches, and these walks are what the analyses, the printers and the planner traverse.
import type { Agg, Catalog, ColumnId, Expr, Type } from './model.ts';
import { aggregateType, exprType } from './expr.ts';

/** What the walks need of a value: its kind, its inputs and its attributes. */
export interface PlanNode {
  readonly kind: string;
  readonly args: readonly PlanNode[];
  readonly attrs: Record<string, any>;
  readonly name: string | null;
}

/** The root operator of a query function: the value its `ret` returns. */
export function root<V extends PlanNode>(fn: { entry: { terminator: { args: readonly unknown[] } | null } }): V {
  const t = fn.entry.terminator;
  if (!t) throw new Error('a query function ends with ret');
  return t.args[0] as V;
}

/** The operators of a plan in post-order (inputs first, left before right), from its root. */
export function postorder<V extends PlanNode>(top: V): V[] {
  const out: V[] = [];
  const visit = (v: V) => {
    for (const a of v.args) visit(a as V);
    out.push(v);
  };
  visit(top);
  return out;
}

/** A node's id: its name. */
export const idOf = (v: PlanNode): string => {
  if (v.name === null) throw new Error(`a plan operator (${v.kind}) has no id`);
  return v.name;
};

/** What an operator produces, statically: its columns' types, and which of them carry a summation bound. */
export interface Shape {
  readonly types: ReadonlyMap<ColumnId, Type>;
  /** FLOAT SUM and AVG aggregates, and the column references that pass them up */
  readonly bounded: ReadonlySet<ColumnId>;
}

/** Every operator's shape, for a logical or a physical plan (the physical operators rename the logical ones). */
export function shapes(top: PlanNode, catalog: Catalog): ReadonlyMap<PlanNode, Shape> {
  const out = new Map<PlanNode, Shape>();
  const fail = (message: string): never => {
    throw new Error(`plan: ${message}`);
  };
  for (const v of postorder(top)) {
    const a = v.attrs;
    const input = out.get(v.args[0])!;
    let s: Shape;
    switch (v.kind) {
      case 'scan':
      case 'seqscan': {
        const t = catalog.tables[a.table];
        s = {
          types: new Map(a.columns.map((c: string) => [`${a.alias}.${c}`, t.columns.find(x => x.name === c)!.type])),
          bounded: new Set(),
        };
        break;
      }
      case 'join':
      case 'nljoin':
      case 'hashjoin':
      case 'mergejoin': {
        const right = out.get(v.args[1])!;
        s = { types: new Map([...input.types, ...right.types]), bounded: new Set([...input.bounded, ...right.bounded]) };
        break;
      }
      case 'project':
        s = {
          types: new Map(a.exprs.map((x: { id: string; expr: Expr }) => [x.id, exprType(x.expr, input.types, fail)])),
          bounded: new Set(
            a.exprs
              .filter((x: { expr: Expr }) => x.expr.kind === 'col' && input.bounded.has(x.expr.id))
              .map((x: { id: string }) => x.id),
          ),
        };
        break;
      case 'aggregate':
      case 'hashagg':
      case 'sortagg':
        s = {
          types: new Map([
            ...a.group.map((g: ColumnId) => [g, input.types.get(g)!] as const),
            ...a.aggs.map((g: Agg) => [g.id, aggregateType(g.fn, g.arg ? exprType(g.arg, input.types, fail) : 'int')] as const),
          ]),
          bounded: new Set(a.aggs.filter((g: Agg) => floatAggregate(g, input.types)).map((g: Agg) => g.id)),
        };
        break;
      default:
        s = input;
    }
    out.set(v, s);
  }
  return out;
}

/** Whether an aggregate sums FLOATs (SUM or AVG of a FLOAT expression): its value depends on the order of addition. */
export const floatAggregate = (g: Agg, types: ReadonlyMap<ColumnId, Type>) =>
  (g.fn === 'sum' || g.fn === 'avg') && exprType(g.arg!, types) === 'float';
