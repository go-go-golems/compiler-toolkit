// normal-form.ts — the SPJ normal form of a query. A maximal sub-plan of scans, selections and inner joins (an SPJ
// block) equals, as a bag, σ_C(S_1 × … × S_n): its leaves' product filtered by the conjunction of every predicate and
// join condition in it (product is associative and commutative over named columns). Two plans whose blocks have the
// same leaves and the same set of conjuncts, and which agree elsewhere, give the same result. `normalForm` renders a
// query that way, as text; equal texts mean equal results, different texts decide nothing.
//
// It is what makes join ordering correct: the join-order pass rebuilds a block over the same leaves with the same
// conjuncts, so the normal form of a query does not change (`test/normal-form.test.ts`). Three conditions keep it
// sound:
//   - a block whose conjuncts contain arithmetic is rendered as its tree: arithmetic can raise, and a reordering
//     evaluates a conjunct on other rows;
//   - a block whose row order can reach the observation is rendered as its tree (a stable sort keeps the input order
//     of rows that tie on every key, unless its keys name every output column; a limit always depends on it);
//   - a distinct renders the columns its input produces (it reads all of them); scan column lists are otherwise left
//     out, so pruning (R8) keeps the normal form.
// The workbench used this as a translation validator; here it is an analysis (cached per revision) and a test oracle.
import { tk } from '@go-go-golems/compiler-toolkit';
import type { Expr, QueryMeta } from './model.ts';
import { canonical } from './expr.ts';
import type { LogicalFn, LogicalValue } from './logical.ts';
import { root } from './plan.ts';
import { orderReaches } from './planning.ts';
import { columnsOf } from './rules.ts';

const sortedUnique = (xs: readonly string[]) => [...new Set(xs)].sort();

/** Flatten nested `kind` (AND or OR), dropping the operator's unit (TRUE for AND, FALSE for OR). */
function flatten(e: Expr, kind: 'and' | 'or'): Expr[] {
  if (e.kind === kind) return e.args.flatMap(a => flatten(a, kind));
  return e.kind === 'lit' && e.value === (kind === 'and') ? [] : [e];
}

/**
 * Canonical text of an expression: AND and OR flattened, their arguments sorted and deduplicated (Kleene's AND and
 * OR are commutative and idempotent, and every argument is evaluated); `>`, `>=` mirrored to `<`, `<=`; the
 * arguments of `=`, `<>`, `+` and `*` ordered.
 */
export function exprText(e: Expr): string {
  switch (e.kind) {
    case 'col':
      return `col(${JSON.stringify(e.id)})`;
    case 'lit':
      return `lit(${JSON.stringify(e.value)})`;
    case 'not':
      return `not(${exprText(e.arg)})`;
    case 'isnull':
      return `isnull(${e.negated ? 'not ' : ''}${exprText(e.arg)})`;
    case 'and':
    case 'or': {
      const args = sortedUnique(flatten(e, e.kind).map(exprText));
      return args.length === 0 ? `lit(${e.kind === 'and'})` : args.length === 1 ? args[0] : `${e.kind}(${args})`;
    }
    case 'cmp': {
      const mirror = e.op === '>' || e.op === '>=';
      const op = mirror ? (e.op === '>' ? '<' : '<=') : e.op;
      let [a, b] = e.args.map(exprText);
      if (mirror) [a, b] = [b, a];
      if ((op === '=' || op === '<>') && b < a) [a, b] = [b, a];
      return `cmp(${op},${a},${b})`;
    }
    case 'arith': {
      let [a, b] = e.args.map(exprText);
      if (e.op !== '-' && b < a) [a, b] = [b, a];
      return `arith(${e.op},${a},${b})`;
    }
  }
}

function hasArith(e: Expr): boolean {
  return e.kind === 'arith'
    ? true
    : e.kind === 'col' || e.kind === 'lit'
      ? false
      : e.kind === 'not' || e.kind === 'isnull'
        ? hasArith(e.arg)
        : e.args.some(hasArith);
}

/** The normal form of a logical query as text. */
export function skeleton(fn: LogicalFn): string {
  const meta = fn.meta as QueryMeta;
  const spj = (v: LogicalValue) => v.kind === 'scan' || v.kind === 'select' || v.kind === 'join';

  /** `ordered`: whether the order of this operator's rows can reach the observation. */
  function skel(v: LogicalValue, ordered: boolean): string {
    if (spj(v)) return block(v, ordered);
    const input = skel(v.args[0], orderReaches(meta, v, ordered));
    return v.kind === 'distinct'
      ? `distinct${canonical({ columns: sortedUnique(columnsOf(v.args[0])) })}(${input})`
      : `${v.kind}${canonical(v.attrs)}(${input})`;
  }

  /** A maximal SPJ block: its normal form, or its tree when the normal form would not be sound. */
  function block(top: LogicalValue, ordered: boolean): string {
    const leaves: string[] = [],
      conjuncts: Expr[] = [];
    (function visit(v: LogicalValue) {
      if (v.is('scan')) leaves.push(`scan ${v.table} AS ${v.alias}`);
      else if (v.kind === 'select') (conjuncts.push(v.attrs.pred), visit(v.args[0]));
      else if (v.kind === 'join') (conjuncts.push(v.attrs.cond), visit(v.args[0]), visit(v.args[1]));
      else leaves.push(skel(v, false));
    })(top);
    if (!ordered && !conjuncts.some(hasArith))
      return `block(${JSON.stringify({
        leaves: leaves.sort(),
        conjuncts: sortedUnique(conjuncts.flatMap(c => flatten(c, 'and')).map(exprText)),
      })})`;
    return (function tree(v: LogicalValue): string {
      if (v.is('scan')) return `scan ${v.table} AS ${v.alias}`;
      if (v.kind === 'select') return `select(${exprText(v.attrs.pred)})(${tree(v.args[0])})`;
      if (v.kind === 'join') return `join(${exprText(v.attrs.cond)})(${tree(v.args[0])},${tree(v.args[1])})`;
      return skel(v, ordered);
    })(top);
  }

  return `query ${JSON.stringify(fn.name)} ${canonical({ output: meta.output, ordered: meta.ordered })} ${skel(root<LogicalValue>(fn), meta.ordered)}`;
}

/** The normal form as an analysis of a logical query, cached per revision. */
export const normalForm = tk.analysis('normal-form', (fn: LogicalFn) => skeleton(fn));
