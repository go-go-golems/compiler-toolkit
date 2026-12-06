// scalar.ts — evaluating a scalar expression on a row, and printing one. Both IRs' eval lambdas (the reference
// evaluator and the executor) evaluate expressions with `evalExpr`; the plan printers and the toolkit's own listing
// (`format`) print them with `showExpr`.
import { QueryError } from './model.ts';
import type { ColumnId, Expr, Row, Type, Value } from './model.ts';
import { exprType } from './expr.ts';
import { and, asValue, compare, not, or, truth } from './values.ts';

/** The value of `e` on `row`, whose columns have the types `types` (arithmetic overflows by its static type). */
export function evalExpr(e: Expr, row: Row, types: ReadonlyMap<ColumnId, Type>): Value {
  switch (e.kind) {
    case 'col': {
      const v = row[e.id];
      if (v === undefined) throw new QueryError('type', `unproduced column ${e.id}`);
      return v;
    }
    case 'lit':
      return e.value;
    case 'cmp':
      return asValue(compare(e.op, evalExpr(e.args[0], row, types), evalExpr(e.args[1], row, types)));
    case 'and':
      return asValue(e.args.map(a => truth(evalExpr(a, row, types))).reduce(and, 'true'));
    case 'or':
      return asValue(e.args.map(a => truth(evalExpr(a, row, types))).reduce(or, 'false'));
    case 'not':
      return asValue(not(truth(evalExpr(e.arg, row, types))));
    case 'isnull':
      return (evalExpr(e.arg, row, types) === null) !== e.negated;
    case 'arith': {
      const a = evalExpr(e.args[0], row, types),
        b = evalExpr(e.args[1], row, types);
      if (a === null || b === null) return null;
      if (typeof a !== 'number' || typeof b !== 'number') throw new QueryError('type', `arithmetic on ${typeof a} and ${typeof b}`);
      const r = e.op === '+' ? a + b : e.op === '-' ? a - b : a * b;
      if (exprType(e, types) === 'int' ? !Number.isSafeInteger(r) : !Number.isFinite(r))
        throw new QueryError('overflow', `${a} ${e.op} ${b} overflows`);
      return r;
    }
  }
}

/** An expression as SQL-like text, parenthesized by precedence; `column` prints a column id. */
export function showExpr(expr: Expr, column: (id: ColumnId) => string = id => id, parent = 0): string {
  const operator = (text: string, precedence: number) => (precedence < parent ? `(${text})` : text);
  const show = (arg: Expr, precedence = 0) => showExpr(arg, column, precedence);
  switch (expr.kind) {
    case 'col':
      return column(expr.id);
    case 'lit':
      if (typeof expr.value === 'string')
        return `'${expr.value.replaceAll("'", "''").replaceAll('\n', '\\n').replaceAll('\r', '\\r')}'`;
      return String(expr.value).toUpperCase();
    case 'not':
      return operator(`NOT ${show(expr.arg, 3)}`, 3);
    case 'isnull':
      return operator(`${show(expr.arg, 5)} IS ${expr.negated ? 'NOT ' : ''}NULL`, 4);
    case 'and':
    case 'or': {
      const precedence = expr.kind === 'and' ? 2 : 1;
      return operator(expr.args.map(arg => show(arg, precedence)).join(` ${expr.kind.toUpperCase()} `), precedence);
    }
    case 'arith':
    case 'cmp': {
      const precedence = expr.kind === 'cmp' ? 4 : expr.op === '*' ? 6 : 5;
      const [left, right] = expr.args;
      return operator(
        `${show(left, expr.kind === 'cmp' ? precedence + 1 : precedence)} ${expr.op} ${show(right, precedence + 1)}`,
        precedence,
      );
    }
  }
}
