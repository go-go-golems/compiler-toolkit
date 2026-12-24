// The functions of arithmetic, each in one place: the code for its value, and what its results can be. Compiled expressions
// and `$eval`, which computes an expression that is a term, both take the code from here.
import type { AnyValue as V } from '@go-go-golems/compiler-toolkit';
import type { Label } from '@go-go-golems/ctk-mid';
import { args, keyOf } from './clauses.ts';
import type { Term } from './cells.ts';
import type { Emit } from './machine.ts';

/** the smallest and the greatest value of an expression */
export type Range = readonly [low: number, high: number];
const ALL: Range = [-(2 ** 31), 2 ** 31 - 1];
/** what the code around a function does for it */
export interface Around {
  /** an operation whose result can have more than 32 bits: then the run goes on at `overflow` */
  exact(op: 'add' | 'sub' | 'mul', x: V, y: V): V;
  readonly overflow: Label;
  /** Can the first operand be the smallest number of 32 bits? */
  readonly least: boolean;
  /** the divisor is 0 */
  readonly zero: Label;
  /** a power that is no integer */
  readonly fraction: Label;
}
export interface Fn {
  /** the value. The operands have 32 bits. `n`: the second one, if it is a number in the program */
  code(c: Emit, on: Around, x: V, y: V, n?: number): V;
  /** the results for operands between these limits. Default: any that has 32 bits */
  range?(x: Range, y: Range): Range;
  /** Can it go wrong, although its range has 32 bits? Default: no */
  partial?(n?: number): boolean;
  /** Is the code short enough to stand in a clause? Default: yes */
  inline?(n?: number): boolean;
}

const corners = (f: (x: number, y: number) => number) => ([a, b]: Range, [c, d]: Range): Range => { const all = [f(a, c), f(a, d), f(b, c), f(b, d)]; return [Math.min(...all), Math.max(...all)]; };
const magnitude = (c: Emit, on: Around, x: V) => c.b.select(on.exact('sub', c.i(0), x), x, c.b['i32.lt_s'](x, c.i(0)));
/** The only quotient with more than 32 bits. */
const exactQuotient = (c: Emit, on: Around, x: V, y: V) => { if (on.least) c.branchOut(c.b['i32.and'](c.eq(x, ALL[0]), c.eq(y, -1)), on.overflow); };
/** The quotient is rounded towards zero. Do the remainder and the divisor have different signs? Then the one rounded down is one less. */
const uneven = (c: Emit, m: V, y: V) => c.b['i32.and'](c.b['i32.ne'](m, c.i(0)), c.b['i32.lt_s'](c.b['i32.xor'](m, y), c.i(0)));
const few = (n?: number) => n !== undefined && n >= 0 && n < 31;

/** x * 2 ** n, rounded down. A negative n shifts to the right. */
function shifted(c: Emit, on: Around, x: V, n: V): V {
  const { b } = c, done = c.label('shifted', ['i32']), right = c.label('right'), far = c.label('far');
  c.branchOut(b['i32.le_s'](n, c.i(0)), right);
  c.branchOut(c.eq(x, 0), done, x);
  c.branchOut(b['i32.gt_u'](n, c.i(31)), on.overflow);
  const y = b['i32.shl'](x, n);
  c.branchOut(b['i32.ne'](b['i32.shr_s'](y, n), x), on.overflow);
  c.goto(done, y);
  c.bind(right);
  c.branchOut(b['i32.lt_s'](n, c.i(-31)), far);
  c.goto(done, b['i32.shr_s'](x, b['i32.sub'](c.i(0), n)));
  c.bind(far);
  c.goto(done, b['i32.shr_s'](x, c.i(31)));
  return c.bind(done)[0];
}
function power(c: Emit, on: Around, x: V, n: V): V {
  const { b } = c, done = c.label('power', ['i32']), negative = c.label('negative');
  c.branchOut(b['i32.lt_s'](n, c.i(0)), negative);
  const [, , value] = c.loop('bit', [n, x, c.i(1)], ([n, x, y], out) => {
    const next = c.label('next', ['i32']), odd = c.label('odd'), even = c.label('even');
    c.need(n, out);
    c.branch(b['i32.and'](n, c.i(1)), odd, even);
    c.bind(odd); c.goto(next, on.exact('mul', y, x));
    c.bind(even); c.goto(next, y);
    const [y1] = c.bind(next), rest = b['i32.shr_u'](n, c.i(1)), more = c.label('more', ['i32']), square = c.label('square'), last = c.label('last');
    c.branch(rest, square, last);
    c.bind(square); c.goto(more, on.exact('mul', x, x));
    c.bind(last); c.goto(more, x);
    return [rest, c.bind(more)[0], y1];
  });
  c.goto(done, value);
  c.bind(negative);                                       // only 1 and -1 have one that is an integer
  c.branchOut(c.eq(x, 1), done, x);
  c.need(c.eq(x, -1), on.fraction);
  c.goto(done, b.select(x, c.i(1), b['i32.and'](n, c.i(1))));
  return c.bind(done)[0];
}

export const FUNCTIONS: Readonly<Record<string, Fn>> = {
  '+/2': { code: (_, on, x, y) => on.exact('add', x, y), range: corners((x, y) => x + y) },
  '-/2': { code: (_, on, x, y) => on.exact('sub', x, y), range: corners((x, y) => x - y) },
  '*/2': { code: (_, on, x, y) => on.exact('mul', x, y), range: corners((x, y) => x * y) },
  '-/1': { code: (c, on, x) => on.exact('sub', c.i(0), x), range: ([a, b]) => [-b, -a] },
  '+/1': { code: (_, _on, x) => x, range: x => x },
  '///2': { partial: () => true, code: (c, on, x, y) => { c.need(y, on.zero); exactQuotient(c, on, x, y); return c.b['i32.div_s'](x, y); } },
  'div/2': { partial: () => true, code: (c, on, x, y) => { c.need(y, on.zero); exactQuotient(c, on, x, y); return c.b['i32.sub'](c.b['i32.div_s'](x, y), uneven(c, c.b['i32.rem_s'](x, y), y)); } },
  'rem/2': { partial: () => true, code: (c, on, x, y) => { c.need(y, on.zero); return c.b['i32.rem_s'](x, y); } },
  'mod/2': { partial: () => true, code: (c, on, x, y) => { c.need(y, on.zero); const m = c.b['i32.rem_s'](x, y); return c.b.select(c.add(m, y), m, uneven(c, m, y)); } },
  'abs/1': { code: magnitude, range: ([a, b]) => [a > 0 ? a : b < 0 ? -b : 0, Math.max(-a, b)] },
  'sign/1': { code: (c, _, x) => c.b['i32.sub'](c.b['i32.gt_s'](x, c.i(0)), c.b['i32.lt_s'](x, c.i(0))), range: () => [-1, 1] },
  'min/2': { code: (c, _, x, y) => c.b.select(x, y, c.b['i32.le_s'](x, y)), range: ([a, b], [c, d]) => [Math.min(a, c), Math.min(b, d)] },
  'max/2': { code: (c, _, x, y) => c.b.select(x, y, c.b['i32.ge_s'](x, y)), range: ([a, b], [c, d]) => [Math.max(a, c), Math.max(b, d)] },
  '/\\/2': { code: (c, _, x, y) => c.b['i32.and'](x, y) },
  '\\//2': { code: (c, _, x, y) => c.b['i32.or'](x, y) },
  'xor/2': { code: (c, _, x, y) => c.b['i32.xor'](x, y) },
  '\\/1': { code: (c, _, x) => c.b['i32.xor'](x, c.i(-1)) },
  '>>/2': { partial: n => !few(n), inline: few, range: ([a, b], [n, m]) => n === m && few(n) ? [a >> n, b >> n] : ALL, code: (c, on, x, y, n) => few(n) ? c.b['i32.shr_s'](x, y) : shifted(c, on, x, on.exact('sub', c.i(0), y)) },
  '<</2': { partial: n => !few(n), inline: few, range: ([a, b], [n, m]) => n === m && few(n) ? [a * 2 ** n, b * 2 ** n] : ALL, code: (c, on, x, y, n) => few(n) ? on.exact('mul', x, c.i(2 ** n!)) : shifted(c, on, x, y) },
  '^/2': { partial: () => true, inline: () => false, code: power },
  '**/2': { partial: () => true, inline: () => false, code: power },
};

const literal = (t: Term | undefined) => t?.type === 'con' && typeof t.value === 'number' ? t.value : undefined;
/** Has a clause code of its own for the expression? If not, `$eval` computes it. */
export const isInline = (t: Term): boolean => t.type === 'var' || literal(t) !== undefined || t.type === 'cmp' && !!FUNCTIONS[keyOf(t)] && (FUNCTIONS[keyOf(t)].inline?.(literal(t.args[1])) ?? true);
/** the values of an expression whose operands have 32 bits. A variable is a cell, which has 28 */
export function bounds(t: Term): Range {
  if (t.type === 'con') return [t.value as number, t.value as number];
  if (t.type === 'var') return [-(2 ** 27), 2 ** 27 - 1];
  const [x, y = x] = args(t).map(within);
  return FUNCTIONS[keyOf(t)].range?.(x, y) ?? ALL;
}
const has32 = ([low, high]: Range): boolean => low >= ALL[0] && high <= ALL[1];
/** the same of a result that has been tested */
const within = (t: Term): Range => { const [low, high] = bounds(t); return [Math.max(low, ALL[0]), Math.min(high, ALL[1])]; };
/** Can the value of this function be computed without a test, once its operands are known? */
export const isTotal = (t: Term): boolean => t.type !== 'cmp' || !FUNCTIONS[keyOf(t)].partial?.(literal(t.args[1])) && has32(bounds(t));

/** The value of an expression whose functions all have code here. `operand` gives the values of its variables. */
export function compute(c: Emit, t: Term, operand: (t: Term) => V, wrong: Label): V {
  if (t.type !== 'cmp') return t.type === 'con' ? c.i(t.value as number) : operand(t);
  const [x, y = x] = t.args.map(a => compute(c, a, operand, wrong)), tested = !has32(bounds(t));
  // Intermediate results may have 32 bits. Only what can have more is tested: X - 1 cannot.
  const exact: Around['exact'] = (op, x, y) => { if (tested) c.branchOut(c.b[`i32.${op}_overflow`](x, y), wrong); return c.b[`i32.${op}`](x, y); };
  return FUNCTIONS[keyOf(t)].code(c, { exact, least: within(t.args[0])[0] === ALL[0], overflow: wrong, zero: wrong, fraction: wrong }, x, y, literal(t.args[1]));
}
