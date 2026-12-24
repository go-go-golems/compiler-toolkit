// Terms to text that reads as the same term again. Follows the writer of the textbook (logic/textbook/lib/05.js, Chapter 5).
import type { Cmp, Term, Var } from './cells.ts';
import { isList } from './clauses.ts';
import { Operators } from './reader.ts';
import type { Fixity } from './reader.ts';

export interface WriteOptions {
  /** the operators to write with. Default: the standard ones */
  operators?: Operators;
  /** the text of a variable. Default: its name */
  name?: (v: Var) => string;
}

/** names that are read without quotes */
const PLAIN = /^(?:[a-z]\w*|(?!\/\*|\.$)[-+*/\\^<>=~:.?@#&$]+|\[\]|\{\}|[!;])$/;
const WORD = /[\p{L}\p{N}_'"]/u, SIGN = /[-+*/\\^<>=~:.?@#&$]/;
const ESCAPES: Readonly<Record<string, string>> = { '\\': '\\\\', "'": "\\'", '\n': '\\n', '\t': '\\t', '\x07': '\\a', '\b': '\\b', '\f': '\\f', '\v': '\\v' };
const standard = new Operators();

const quoted = (s: string) => PLAIN.test(s) ? s : `'${s.replace(/[\\'\n\t\x07\b\f\v]/g, c => ESCAPES[c])}'`;
/** a and then b, as separate tokens */
function join(a: string, b: string): string {
  const x = a[a.length - 1], y = b[0];
  return WORD.test(x) && (WORD.test(y) || y === '(') || SIGN.test(x) && SIGN.test(y) ? `${a} ${b}` : a + b;
}

class Writer {
  /** none: every structure is written as name(arguments) */
  readonly #operators: Operators | undefined;
  readonly #name: (v: Var) => string;
  constructor(operators: Operators | undefined, name: (v: Var) => string = v => v.name) { this.#operators = operators; this.#name = name; }

  /** the text of a term where a priority of at most `max` is allowed */
  term(t: Term, max: number): string {
    if (t.type === 'var') return this.#name(t);
    if (t.type === 'con') return typeof t.value === 'number' ? String(t.value) : quoted(t.value);
    if (isList(t)) return this.#list(t);
    if (t.name === '{}' && t.args.length === 1) return `{${this.term(t.args[0], 1200)}}`;
    const op = this.#operatorOf(t);
    if (!op) return `${quoted(t.name)}(${t.args.map(x => this.term(x, 999)).join()})`;
    const s = this.#operator(op, t.args);
    return op.priority > max ? `(${s})` : s;
  }
  /** a term beside an operator: another operator's name alone needs brackets there */
  operand(t: Term, max: number): string {
    const s = this.term(t, max);
    return t.type === 'con' && typeof t.value === 'string' && (this.#operators?.prefix(t.value) || this.#operators?.other(t.value)) ? `(${s})` : s;
  }
  #operatorOf(t: Term): Fixity | undefined {
    if (t.type !== 'cmp' || t.args.length > 2) return undefined;
    const prefix = t.args.length === 1 ? this.#operators?.prefix(t.name) : undefined, other = this.#operators?.other(t.name);
    return prefix ?? (other && (other.right === undefined ? 1 : 2) === t.args.length ? other : undefined);
  }
  #operator(op: Fixity, [a, b]: Term[]): string {
    const name = op.name === ',' ? ',' : quoted(op.name);
    if (op.left === undefined) {
      const s = this.operand(a, op.right!), operand = name === '-' && /^\d/.test(s) ? `(${s})` : s;       // - (1) is no number
      return operand[0] === '(' ? `${name} ${operand}` : join(name, operand);                              // and - (a,b) has one argument
    }
    // With & as xfy 500 beside + as yfx 500, a & b + c is read as a & (b + c): then (a & b) + c needs its brackets.
    const left = join(this.operand(a, this.#operatorOf(a)?.right === op.priority ? op.priority - 1 : op.left), name);
    return op.right === undefined ? left : join(left, this.operand(b, op.right));
  }
  #list(t: Cmp): string {
    const items: string[] = [];
    let rest: Term = t;
    for (; isList(rest); rest = (rest as Cmp).args[1]) items.push(this.term((rest as Cmp).args[0], 999));
    return `[${items.join()}${rest.type === 'con' && rest.value === '[]' ? '' : `|${this.term(rest, 999)}`}]`;
  }
}
const write = (f: () => string): string => {
  try { return f(); } catch (e) { throw e instanceof RangeError ? Error('a term is nested too deeply to be written') : e; }
};

/** The text of a term, with operators, and with quotes where a name needs them. */
export const writeq = (t: Term, { operators = standard, name }: WriteOptions = {}): string => write(() => new Writer(operators, name).term(t, 1200));
/** The same without operators: `1 + 2` is `+(1,2)`. */
export const writeCanonical = (t: Term, { name }: Omit<WriteOptions, 'operators'> = {}): string => write(() => new Writer(undefined, name).term(t, 1200));
/** `X = t`, in which t is an operand of `=`. */
export const writeBinding = (x: string, t: Term, { operators = standard, name }: WriteOptions = {}): string => write(() => `${x} = ${new Writer(operators, name).operand(t, 699)}`);

/** Names for variables that have none: _A, _B … in the order in which they appear. */
export function naming(): (v: Var) => string {
  const seen = new Map<Var | string, string>();
  return v => {
    const key = /^_G\d+$/.test(v.name) ? v.name : v;              // read back from memory, a variable has an object for each place
    let name = seen.get(key);
    if (name === undefined) seen.set(key, name = `_${String.fromCharCode(65 + seen.size % 26)}${seen.size < 26 ? '' : Math.floor(seen.size / 26)}`);
    return name;
  };
}
