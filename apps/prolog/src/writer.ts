// Terms to text that reads as the same term again. Follows the writer of the textbook (logic/textbook/lib/05.js, Chapter 5).
import type { Term, Var } from './cells.ts';
import { args, isList } from './clauses.ts';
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

const quote = (s: string) => PLAIN.test(s) ? s : `'${s.replace(/[\\'\n\t\x07\b\f\v]/g, c => ESCAPES[c])}'`;

/** What is still to be written: a text that has to be a token of its own; one that stands directly behind the last; a term where a priority of at most `max` is allowed; what is left of a list; or the beginning or the end of a prefix operator's operand. */
type Work = { token: string } | { text: string } | { term: Term; max: number; operand?: true } | { rest: Term } | { begin: Operand } | { end: Operand };
/** The operand of a prefix operator, before its first token is known. `minus`: a digit at its beginning would make a number. */
interface Operand { readonly minus: boolean; brackets: boolean }

class Writer {
  readonly #out: string[] = [];
  /** the last character */
  #last = '';
  #operand: Operand | undefined;
  /** none: every structure is written as name(arguments) */
  readonly #operators: Operators | undefined;
  readonly #variable: (v: Var) => string;
  readonly #name: (s: string) => string;
  constructor(operators: Operators | undefined, variable: (v: Var) => string = v => v.name, name = quote) { this.#operators = operators; this.#variable = variable; this.#name = name; }

  /** A term can be nested as deeply as the heap is large, so what is still to be done stands on a stack of its own. */
  write(...first: Work[]): string {
    for (const work = first.reverse(); work.length;) {
      const w = work.pop()!, next = (...xs: Work[]) => { while (xs.length) work.push(xs.pop()!); };
      if ('token' in w) this.#put(w.token);
      else if ('text' in w) this.#put(w.text, false);
      else if ('rest' in w) {
        const { rest } = w;
        if (isList(rest)) next({ text: ',' }, { term: args(rest)[0], max: 999 }, { rest: args(rest)[1] });
        else next(...rest.type === 'con' && rest.value === '[]' ? [] : [{ text: '|' }, { term: rest, max: 999 }] as Work[], { text: ']' });
      } else if ('begin' in w) this.#operand = w.begin;
      else if ('end' in w) { this.#operand = undefined; if (w.end.brackets) this.#put(')', false); }
      else next(...this.#parts(w.term, w.max, w.operand));
    }
    return this.#out.join('');
  }
  #put(s: string, apart = true): void {
    if (!s) return;
    const x = this.#last, y = s[0], operand = this.#operand;
    this.#operand = undefined;
    if (operand?.minus && /\d/.test(y)) { operand.brackets = true; this.#out.push(' ('); }               // - (1) is no number
    else if (operand && y === '(' || apart && x && (WORD.test(x) && (WORD.test(y) || y === '(') || SIGN.test(x) && SIGN.test(y))) this.#out.push(' ');      // and - (a,b) has one argument
    this.#out.push(s);
    this.#last = s[s.length - 1];
  }

  #parts(t: Term, max: number, operand?: true): Work[] {
    if (t.type === 'var') return [{ token: this.#variable(t) }];
    if (t.type === 'con') {
      if (typeof t.value === 'number') return [{ token: String(t.value) }];
      const name = { token: this.#name(t.value) };        // beside an operator, the name of another one needs brackets
      return operand && (this.#operators?.prefix(t.value) || this.#operators?.other(t.value)) ? [{ token: '(' }, name, { text: ')' }] : [name];
    }
    if (isList(t)) return [{ token: '[' }, { term: t.args[0], max: 999 }, { rest: t.args[1] }];
    if (t.name === '{}' && t.args.length === 1) return [{ token: '{' }, { term: t.args[0], max: 1200 }, { text: '}' }];
    const op = this.#operatorOf(t);
    if (!op) return [{ token: this.#name(t.name) }, ...t.args.flatMap((x, i): Work[] => [{ text: i ? ',' : '(' }, { term: x, max: 999 }]), { text: ')' }];
    const parts = this.#operator(op, t.args);
    return op.priority > max ? [{ token: '(' }, ...parts, { text: ')' }] : parts;
  }
  #operatorOf(t: Term): Fixity | undefined {
    if (t.type !== 'cmp' || t.args.length > 2) return undefined;
    const prefix = t.args.length === 1 ? this.#operators?.prefix(t.name) : undefined, other = this.#operators?.other(t.name);
    return prefix ?? (other && (other.right === undefined ? 1 : 2) === t.args.length ? other : undefined);
  }
  #operator(op: Fixity, [a, b]: Term[]): Work[] {
    const name = { token: op.name === ',' ? ',' : this.#name(op.name) };
    if (op.left === undefined) {
      const operand: Operand = { minus: op.name === '-', brackets: false };
      return [name, { begin: operand }, { term: a, max: op.right!, operand: true }, { end: operand }];
    }
    // With & as xfy 500 beside + as yfx 500, a & b + c is read as a & (b + c): then (a & b) + c needs its brackets.
    const left: Work[] = [{ term: a, max: this.#operatorOf(a)?.right === op.priority ? op.priority - 1 : op.left, operand: true }, name];
    return op.right === undefined ? left : [...left, { term: b, max: op.right, operand: true }];
  }
}

/** The text of a term, with operators, and with quotes where a name needs them. */
export const writeq = (t: Term, { operators = standard, name }: WriteOptions = {}): string => new Writer(operators, name).write({ term: t, max: 1200 });
/** The same without quotes, for people: it may read as another term. */
export const write = (t: Term, { operators = standard, name }: WriteOptions = {}): string => new Writer(operators, name, s => s).write({ term: t, max: 1200 });
/** The same as `writeq` without operators: `1 + 2` is `+(1,2)`. */
export const writeCanonical = (t: Term, { name }: Omit<WriteOptions, 'operators'> = {}): string => new Writer(undefined, name).write({ term: t, max: 1200 });
/** `X = t`, in which t is an operand of `=`. */
export const writeBinding = (x: string, t: Term, { operators = standard, name }: WriteOptions = {}): string => `${x} = ${new Writer(operators, name).write({ term: t, max: 699, operand: true })}`;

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
