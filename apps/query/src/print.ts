// print.ts — plans as indented trees, one operator per line with its id, logical (σ, ⋈, γ, π, δ, τ, λ) or physical
// (the operator names), optionally with each operator's estimated rows and cost. The format is the workbench's, so
// the two compilers' plans can be compared line by line.
import type { ColumnId, Expr, OutputColumn, QueryMeta, SortKey, Agg } from './model.ts';
import { showExpr } from './scalar.ts';
import { idOf, root } from './plan.ts';
import type { PlanNode } from './plan.ts';

type Estimates = ReadonlyMap<PlanNode, { readonly rows: number; readonly cost?: number }>;

/** A query function's plan as text. */
export function printPlan(
  fn: { name: string; meta: Record<string, any>; entry: any },
  estimates?: Estimates,
  physical = false,
): string {
  const { output, ordered } = fn.meta as QueryMeta;
  const out = output.map(col => `${col.name} ← ${col.id}`).join(', ');
  const lines = [`query ${fn.name} (${ordered ? 'ordered' : 'bag'})  output: ${out}`];
  const print = (expr: Expr) => showExpr(expr);
  const sortColumn = (id: ColumnId) => {
    const matches = output.filter((col: OutputColumn) => col.id === id);
    if (matches.length !== 1) return id;
    const name = matches[0].name;
    return output.filter(col => col.name === name).length === 1 ? name : id;
  };

  function visit(v: PlanNode, indent: string, branch = ''): void {
    const id = idOf(v);
    const a = v.attrs;
    let label: string;
    switch (v.kind) {
      case 'scan':
      case 'seqscan':
        label = `${v.kind} ${a.table} AS ${a.alias} (${a.columns.join(', ')})`;
        break;
      case 'select':
      case 'filter':
        label = `${v.kind === 'select' ? 'σ' : 'filter'} ${print(a.pred)}`;
        break;
      case 'project':
        label = `${physical ? 'project' : 'π'} ${a.exprs.map(({ id, expr }: { id: string; expr: Expr }) => `${id} ← ${print(expr)}`).join(', ')}`;
        break;
      case 'join':
        label = a.cond.kind === 'lit' && a.cond.value === true ? '×' : `⋈ ${print(a.cond)}`;
        break;
      case 'nljoin':
        label = `nljoin ${print(a.cond)}`;
        break;
      case 'hashjoin':
      case 'mergejoin': {
        const keys = a.keys.map(([left, right]: [Expr, Expr]) => `${print(left)} = ${print(right)}`).join(', ');
        const build = v.kind === 'hashjoin' ? ` build ${a.build}` : '';
        const residual = a.residual ? `; residual ${print(a.residual)}` : '';
        label = `${v.kind}${build}; keys ${keys}${residual}`;
        break;
      }
      case 'aggregate':
      case 'hashagg':
      case 'sortagg': {
        const group = a.group.length ? `group ${a.group.join(', ')}` : 'global';
        const aggs = a.aggs.map((agg: Agg) => {
          const fn = agg.fn === 'count*' ? 'count' : agg.fn;
          const name = agg.id.startsWith(`${id}.`) ? agg.id.slice(id.length + 1) : agg.id;
          return `${name} = ${fn}(${agg.distinct ? 'DISTINCT ' : ''}${agg.arg ? print(agg.arg) : '*'})`;
        });
        label = `${v.kind === 'aggregate' ? 'γ' : v.kind} ${[group, aggs.join(', ')].filter(Boolean).join('; ')}`;
        break;
      }
      case 'distinct':
        label = 'δ';
        break;
      case 'hashdistinct':
        label = 'hashdistinct';
        break;
      case 'sort':
        label = `${a.enforcer ? 'sort (enforcer)' : physical ? 'sort' : 'τ'} ${a.keys
          .map((key: SortKey) => `${showExpr(key.expr, sortColumn)} ${key.desc ? 'DESC' : 'ASC'}`)
          .join(', ')}`;
        break;
      case 'limit':
        label = `${physical ? 'limit' : 'λ'} ${a.count}`;
        break;
      default:
        label = v.kind;
    }
    const estimate = estimates?.get(v);
    const cost = estimate?.cost === undefined ? '' : `, cost ${estimate.cost}`;
    const stats = estimate ? `  [rows ${estimate.rows}${cost}]` : '';
    lines.push(`${id.padEnd(4)} ${indent}${branch}${label}${stats}`);
    const childIndent = indent + (branch === '├ ' ? '│ ' : branch ? '  ' : '');
    if (v.args.length === 1) visit(v.args[0], childIndent, '└ ');
    if (v.args.length === 2) {
      visit(v.args[0], childIndent, '├ ');
      visit(v.args[1], childIndent, '└ ');
    }
  }
  visit(root<PlanNode>(fn), '');
  return lines.join('\n');
}
