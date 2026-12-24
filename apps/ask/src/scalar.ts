// scalar.ts — the operators and functions that cost nothing: which arguments they take, what they give, and what
// they mean. The meaning is SQLite's: NULL in, NULL out, except where noted; integer division cuts off; division by
// zero is NULL; LIKE ignores the case of ASCII letters; text is ordered by its UTF-8 bytes.
import type { SqlType, Value } from './model.ts';

/** The type of an argument as written. A NULL literal takes the type its place wants. */
export type Kind = SqlType | 'null';
interface Signature {
  readonly args: readonly SqlType[];
  readonly gives: SqlType;
}
export interface Scalar {
  /** what the function gives for these arguments, or what is wrong with them */
  readonly sign: (args: readonly Kind[]) => Signature | string;
  readonly eval: (args: readonly any[], gives: SqlType) => Value;
  /** NULL if any argument is NULL, without looking at the others */
  readonly strict: boolean;
}

export const isNumeric = (t: Kind) => t === 'integer' || t === 'real' || t === 'null';
const same = (n: number, of: SqlType): SqlType[] => Array(n).fill(of);
const list = (args: readonly Kind[]) => args.map(a => a.toUpperCase()).join(', ');

/** Text in the order of its UTF-8 bytes, which is code point order: surrogates come after everything else. */
export function compareText(a: string, b: string): number {
  for (let i = 0; i < a.length && i < b.length; i++) {
    const x = a.charCodeAt(i), y = b.charCodeAt(i);
    if (x === y) continue;
    const high = (c: number) => (c >= 0xd800 && c < 0xe000 ? 1 : 0);
    return high(x) - high(y) || x - y;
  }
  return a.length - b.length;
}
/** ORDER BY's order: NULL first, then false before true, numbers, or text. */
export function order(a: Value, b: Value): number {
  if (a === null || b === null) return a === b ? 0 : a === null ? -1 : 1;
  return typeof a === 'string' ? compareText(a, b as string) : Number(a) - Number(b);
}

/**
 * A number as text: in SQLite's notation, with as many digits as it takes to get the same number back. SQLite stops at
 * 15 digits or goes on to 17, depending on its version.
 */
export function numberText(x: number, type: SqlType): string {
  if (type === 'integer') return String(x + 0);
  if (!Number.isFinite(x)) return x > 0 ? 'Inf' : '-Inf';
  const [mantissa, power] = x.toExponential().split('e');
  const digits = mantissa.replace(/[-.]/g, ''), sign = x < 0 ? '-' : '', at = Number(power);
  if (at < -4 || at >= 17) return `${sign}${digits[0]}.${digits.slice(1) || '0'}e${at < 0 ? '-' : '+'}${String(Math.abs(at)).padStart(2, '0')}`;
  if (at < 0) return `${sign}0.${'0'.repeat(-at - 1)}${digits}`;
  return `${sign}${digits.slice(0, at + 1).padEnd(at + 1, '0')}.${digits.slice(at + 1) || '0'}`;
}
/** The number a text starts with, or 0. */
const textNumber = (s: string) => Number(/^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/.exec(s)?.[1] ?? 0);

const likes = new Map<string, RegExp>();
/** LIKE as a regular expression: `%` is any text, `_` one character. */
export function likePattern(p: string): RegExp {
  let r = likes.get(p);
  if (!r) {
    const body = [...p].map(c => (c === '%' ? '[^]*' : c === '_' ? '[^]' : /[a-z]/i.test(c) ? `[${c.toLowerCase()}${c.toUpperCase()}]` : c.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&')));
    likes.set(p, (r = new RegExp(`^${body.join('')}$`, 'u')));
  }
  return r;
}

function substr(s: string, start: number, count?: number): string {
  const cs = [...s];
  let n = count ?? Infinity;
  let from = start > 0 ? start - 1 : start < 0 ? cs.length + start : 0;
  if (start === 0 && n > 0 && count !== undefined) n--;
  if (from < 0) {
    if (n > 0) n = Math.max(0, n + from);
    from = 0;
  }
  if (n < 0) {
    const to = from;
    from = Math.max(0, from + n);
    n = to - from;
  }
  return cs.slice(from, from + n).join('');
}

function safe(x: number, gives: SqlType): number {
  if (gives === 'integer' && !Number.isSafeInteger(x)) throw new RangeError('an INTEGER result is outside ±(2^53 - 1)');
  return x;
}
const table = new Map<string, Scalar>();
function def(name: string, sign: Scalar['sign'], evaluate: Scalar['eval'], strict = true): void {
  const run: Scalar['eval'] = strict ? (args, gives) => (args.includes(null) ? null : evaluate(args, gives)) : evaluate;
  table.set(name, { sign, eval: run, strict });
}
const fixed = (args: readonly SqlType[], gives: SqlType, least = args.length): Scalar['sign'] => given =>
  given.length < least || given.length > args.length
    ? `takes ${least === args.length ? least : `${least} or ${args.length}`} argument${args.length === 1 ? '' : 's'}, not ${given.length}`
    : given.every((g, i) => g === 'null' || g === args[i] || (args[i] === 'real' && g === 'integer'))
      ? { args: args.slice(0, given.length), gives }
      : `takes ${list(args)}, not ${list(given)}`;

const arithmetic: Scalar['sign'] = given => {
  if (!given.every(isNumeric)) return `needs numbers, not ${list(given)}`;
  const gives = given.includes('real') ? 'real' : 'integer';
  return { args: same(given.length, gives), gives };
};
def('+', arithmetic, ([a, b], t) => safe(a + b, t));
def('-', arithmetic, ([a, b], t) => safe(a - b, t));
def('*', arithmetic, ([a, b], t) => safe(a * b, t));
def('/', arithmetic, ([a, b], t) => (b === 0 ? null : t === 'integer' ? Math.trunc(a / b) : a / b));
def('%', fixed(['integer', 'integer'], 'integer'), ([a, b]) => (b === 0 ? null : a % b));
def('neg', arithmetic, ([a]) => -a);

/** The type two values share when they are compared or chosen between. */
export function shared(given: readonly Kind[]): SqlType | null {
  const known = [...new Set(given.filter(g => g !== 'null'))] as SqlType[];
  if (known.length < 2) return known[0] ?? 'text';
  return known.every(isNumeric) ? 'real' : null;
}
const comparison = (ordered: boolean): Scalar['sign'] => given => {
  const t = shared(given);
  if (!t) return `cannot compare ${given.map(g => g.toUpperCase()).join(' with ')}`;
  return ordered && t === 'boolean' ? 'cannot order BOOLEAN' : { args: same(2, t), gives: 'boolean' };
};
const compared: [string, boolean, (c: number) => boolean][] = [
  ['=', false, c => c === 0], ['<>', false, c => c !== 0],
  ['<', true, c => c < 0], ['<=', true, c => c <= 0], ['>', true, c => c > 0], ['>=', true, c => c >= 0],
];
for (const [name, ordered, holds] of compared) def(name, comparison(ordered), ([a, b]) => holds(order(a, b)));

const logic: Scalar['sign'] = given =>
  given.every(g => g === 'boolean' || g === 'null') ? { args: same(given.length, 'boolean'), gives: 'boolean' } : `needs conditions, not ${list(given)}`;
def('and', logic, xs => (xs.includes(false) ? false : xs.includes(null) ? null : true), false);
def('or', logic, xs => (xs.includes(true) ? true : xs.includes(null) ? null : false), false);
def('not', logic, ([a]) => !a);
def('is null', given => ({ args: given.map(g => (g === 'null' ? 'text' : g)), gives: 'boolean' }), ([a]) => a === null, false);

const chosen = (given: readonly Kind[]): Signature | string => {
  const t = shared(given);
  return t ? { args: same(given.length, t), gives: t } : `cannot give both ${list([...new Set(given)])}`;
};
def('coalesce', chosen, xs => xs.find(x => x !== null) ?? null, false);
// case(condition, value, condition, value, …, otherwise)
def('case', given => {
  const values = chosen(given.filter((_, i) => i % 2 === 1 || i === given.length - 1));
  if (typeof values === 'string') return values;
  if (given.some((g, i) => i % 2 === 0 && i < given.length - 1 && g !== 'boolean' && g !== 'null')) return 'WHEN needs a condition';
  return { args: given.map((_, i) => (i % 2 === 0 && i < given.length - 1 ? 'boolean' : values.gives)), gives: values.gives };
}, xs => {
  for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i] === true) return xs[i + 1];
  return xs[xs.length - 1];
}, false);

def('||', fixed(['text', 'text'], 'text'), ([a, b]) => a + b);
def('like', fixed(['text', 'text'], 'boolean'), ([a, p]) => likePattern(p).test(a));
def('lower', fixed(['text'], 'text'), ([a]) => a.replace(/[A-Z]+/g, (c: string) => c.toLowerCase()));
def('upper', fixed(['text'], 'text'), ([a]) => a.replace(/[a-z]+/g, (c: string) => c.toUpperCase()));
def('trim', fixed(['text'], 'text'), ([a]) => a.replace(/^ +| +$/g, ''));
def('length', fixed(['text'], 'integer'), ([a]) => [...a].length);
def('instr', fixed(['text', 'text'], 'integer'), ([a, b]) => { const i = a.indexOf(b); return i < 0 ? 0 : [...a.slice(0, i)].length + 1; });
def('substr', fixed(['text', 'integer', 'integer'], 'text', 2), ([a, from, n]) => substr(a, from, n));
def('replace', fixed(['text', 'text', 'text'], 'text'), ([a, from, to]) => (from === '' ? a : a.split(from).join(to)));
def('abs', arithmetic, ([a]) => Math.abs(a));
def('round', fixed(['real', 'integer'], 'real', 1), ([a, n = 0]) => (Number.isFinite(a) ? Number(a.toFixed(Math.max(0, Math.min(30, n)))) : a));
// CAST. A text gives the number it starts with.
def('integer to real', fixed(['integer'], 'real'), ([a]) => a);
def('integer to text', fixed(['integer'], 'text'), ([a]) => numberText(a, 'integer'));
def('real to text', fixed(['real'], 'text'), ([a]) => numberText(a, 'real'));
def('real to integer', fixed(['real'], 'integer'), ([a]) => safe(Math.trunc(a), 'integer'));
def('text to integer', fixed(['text'], 'integer'), ([a]) => safe(Math.trunc(textNumber(a)), 'integer'));
def('text to real', fixed(['text'], 'real'), ([a]) => textNumber(a));

export const SCALARS: ReadonlyMap<string, Scalar> = table;
