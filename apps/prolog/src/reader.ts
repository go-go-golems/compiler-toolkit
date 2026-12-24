// Text to clauses: tokens, operators, and a parser that reads the longest term of a priority. Follows the reader of the
// textbook (logic/textbook/lib/05.js, Chapter 5), with a place for every clause and every mistake.
import { cmp, con, SMALL, variable } from './cells.ts';
import type { Clause, Position, Term, Var } from './cells.ts';
import { args, isList, keyOf } from './clauses.ts';
import { SourceError } from './errors.ts';

// ------------------------------------------------------------------------------------------------------------ operators
export type OperatorType = 'xfx' | 'xfy' | 'yfx' | 'fy' | 'fx' | 'xf' | 'yf';
export interface Operator { readonly priority: number; readonly type: OperatorType; readonly name: string }
/** an operator with the highest priorities of its arguments: a prefix operator has no left one, a postfix one no right one */
export interface Fixity extends Operator { readonly left?: number; readonly right?: number }
/** a mistake in the arguments of a predicate: in words, and as the error of the standard */
export interface Mistake { readonly message: string; readonly error: Term }

const STANDARD: readonly [number, OperatorType, string][] = [
  [1200, 'xfx', ':- -->'], [1200, 'fx', ':- ?-'],
  [1100, 'xfy', ';'], [1050, 'xfy', '->'], [1000, 'xfy', ','], [900, 'fy', '\\+'],
  [700, 'xfx', '= \\= == \\== @< @=< @> @>= =.. is =:= =\\= < =< > >='],
  [600, 'xfy', ':'], [500, 'yfx', '+ - /\\ \\/'], [400, 'yfx', '* / // rem mod div << >>'],
  [200, 'xfx', '**'], [200, 'xfy', '^'], [200, 'fy', '- + \\'],
];
const TYPES: readonly string[] = ['xfx', 'xfy', 'yfx', 'fy', 'fx', 'xf', 'yf'] satisfies OperatorType[];
const PRIORITY = 'the priority is a number from 0 to 1200', TYPE = `the type is one of ${TYPES.join(', ')}`, NAMES = 'the third argument is a name or a list of names';

export class Operators {
  readonly #prefix = new Map<string, Fixity>();
  readonly #other = new Map<string, Fixity>();
  constructor() { for (const [priority, type, names] of STANDARD) for (const name of names.split(' ')) this.add(priority, type, name); }

  prefix(name: string): Fixity | undefined { return this.#prefix.get(name); }
  /** the infix or postfix operator of this name */
  other(name: string): Fixity | undefined { return this.#other.get(name); }
  /** Priority 0 removes the operator. */
  add(priority: number, type: OperatorType, name: string): void {
    const f = type.indexOf('f'), table = f === 0 ? this.#prefix : this.#other;
    const most = (side: string | undefined) => side === 'y' ? priority : side === 'x' ? priority - 1 : undefined;
    if (priority === 0) table.delete(name);
    else table.set(name, { priority, type, name, left: most(type[f - 1]), right: most(type[f + 1]) });
  }
  /** Carry out op/3, or say what is wrong with its arguments: the tests of the standard, in its order. */
  declare([p, type, names]: readonly Term[]): Mistake | undefined {
    const mistake = (message: string, error: string, ...args: Term[]): Mistake => ({ message, error: cmp('error', cmp(error, ...args), variable('_')) });
    const { items, tail } = elements(names), one = tail === names && valueOf(tail) !== '[]', all = one ? [names] : items;
    if ([p, type, tail, ...items].some(t => t.type === 'var')) return mistake('an argument is a variable', 'instantiation_error');
    if (tail.type === 'cmp' || !one && valueOf(tail) !== '[]') return mistake(NAMES, 'type_error', con('list'), names);
    const priority = valueOf(p), kind = valueOf(type);
    if (typeof priority !== 'number') return mistake(PRIORITY, 'type_error', con('integer'), p);
    if (typeof kind !== 'string') return mistake(TYPE, 'type_error', con('atom'), type);
    for (const t of all) if (typeof valueOf(t) !== 'string') return mistake(NAMES, 'type_error', con(one ? 'list' : 'atom'), t);
    if (priority < 0 || priority > 1200) return mistake(PRIORITY, 'domain_error', con('operator_priority'), p);
    if (!TYPES.includes(kind)) return mistake(TYPE, 'domain_error', con('operator_specifier'), type);
    /** Is there a postfix operator of this name where an infix one is declared, or the other way round? */
    const clash = (name: string) => { const old = kind[0] === 'f' ? undefined : this.other(name); return old !== undefined && old.type.length !== kind.length; };
    for (const t of all) {
      const name = valueOf(t) as string, bar = name === '|' && (kind.length < 3 || priority > 0 && priority < 1001);
      if (name === ',') return mistake('the operator , cannot be changed', 'permission_error', con('modify'), con('operator'), t);
      if (name === '[]' || name === '{}' || bar || priority > 0 && clash(name)) return mistake(`${name} cannot be an operator of this type and priority`, 'permission_error', con('create'), con('operator'), t);
    }
    for (const t of all) if (!clash(valueOf(t) as string)) this.add(priority, kind as OperatorType, valueOf(t) as string);
    return undefined;
  }
  /** What to add to the standard operators to get these. */
  changed(): Operator[] {
    const standard = new Operators(), out: Operator[] = [];
    for (const [mine, theirs] of [[this.#prefix, standard.#prefix], [this.#other, standard.#other]]) {
      for (const { priority, type, name } of mine.values()) if (theirs.get(name)?.type !== type || theirs.get(name)!.priority !== priority) out.push({ priority, type, name });
      for (const { type, name } of theirs.values()) if (!mine.has(name)) out.push({ priority: 0, type, name });
    }
    return out;
  }
}
const valueOf = (t: Term) => t.type === 'con' ? t.value : undefined;
/** the elements of a list, and what stands behind the last one */
function elements(t: Term): { items: Term[]; tail: Term } {
  const items: Term[] = [];
  for (; isList(t); t = args(t)[1]) items.push(args(t)[0]);
  return { items, tail: t };
}

// --------------------------------------------------------------------------------------------------------------- tokens
export type TokenKind = 'name' | 'var' | 'number' | 'string' | 'end' | 'eof' | '(' | ')' | '[' | ']' | '{' | '}' | '|' | ',';
/** `pos`: where it begins in the text. `open`: a bracket is the very next character. */
export interface Token { kind: TokenKind; text: string; pos: number; open: boolean }

/** tried in this order: a full stop is also a symbol character, and 0'a begins with a digit */
const KINDS: readonly [TokenKind | 'layout' | 'mark', RegExp][] = [
  ['layout', /(\s|%[^\n]*|\/\*[^]*?\*\/)+/uy],
  ['end', /\.(?=\s|%|$)/uy],
  ['number', /0'(''|\\x[\da-fA-F]+\\|\\[0-7]+\\|\\[^]|[^'\\])|0x[\da-fA-F]+|0o[0-7]+|0b[01]+/uy],
  ['number', /\d+(\.\d+([eE][-+]?\d+)?)?/uy],
  ['var', /[A-Z_]\w*/uy],
  ['name', /[a-z]\w*|(?!\/\*)[-+*/\\^<>=~:.?@#&$]+|[!;]/uy],
  ['name', /'(''|\\x[\da-fA-F]+\\|\\[0-7]+\\|\\(?!x[\da-fA-F]+\\|[0-7]+\\)[^]|[^'\\\n])*'/uy],
  ['string', /"(""|\\x[\da-fA-F]+\\|\\[0-7]+\\|\\(?!x[\da-fA-F]+\\|[0-7]+\\)[^]|[^"\\\n])*"/uy],
  ['mark', /[()[\]{}|,]/uy],
];
const END = 'the end of the text';

/** the tokens one after the other, so that the first mistake of a text is the one that is reported */
function* scan(text: string): Generator<Token, void, void> {
  for (let pos = 0; pos < text.length;) {
    const kind = KINDS.find(([, re]) => { re.lastIndex = pos; return re.test(text); });
    if (!kind) throw new SourceError(problemAt(text, pos), places(text)(pos));
    const end = kind[1].lastIndex, s = text.slice(pos, end);
    if (kind[0] !== 'layout') yield { kind: kind[0] === 'mark' ? s as TokenKind : kind[0], text: s, pos, open: text[end] === '(' };
    pos = end;
  }
  yield { kind: 'eof', text: END, pos: text.length, open: false };
}
export const tokenize = (text: string): Token[] => [...scan(text)];
const problemAt = (text: string, pos: number) => text[pos] === "'" ? 'a quoted name is not closed on its line'
  : text[pos] === '"' ? 'a quoted text is not closed on its line'
  : text.startsWith('/*', pos) ? 'a comment is not closed' : `unexpected character ${String.fromCodePoint(text.codePointAt(pos)!)}`;
/** the line and the column of a place in a text */
function places(text: string): (pos: number) => Position {
  const starts = [0];
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
  return pos => {
    let lo = 0;
    for (let hi = starts.length; hi - lo > 1;) { const mid = lo + hi >> 1; if (starts[mid] <= pos) lo = mid; else hi = mid; }
    return { line: lo + 1, column: pos - starts[lo] + 1 };
  };
}

const ESCAPES: Readonly<Record<string, string>> = { n: '\n', t: '\t', a: '\x07', b: '\b', f: '\f', v: '\v', '\\': '\\', "'": "'", '"': '"', '`': '`', '\n': '' };
/** the characters of a quoted text. The quotation mark around it stands twice in it, the other one is a character like all others */
const unquote = (s: string, mark: string, fail: (message: string) => never) =>
  s.replace(/''|""|\\(?:x([\da-fA-F]+)\\|([0-7]+)\\|([^]))/gu, (all, hex?: string, octal?: string, c?: string) => {
    if (c !== undefined) return ESCAPES[c] ?? fail(`\\${c} is not an escape`);
    if (hex === undefined && octal === undefined) return all[0] === mark ? mark : all;
    const code = hex === undefined ? parseInt(octal!, 8) : parseInt(hex, 16);
    return code > 0x10ffff ? fail(`${all} is not a character`) : String.fromCodePoint(code);
  });

// --------------------------------------------------------------------------------------------------------------- parser
/** what a text in double quotes stands for */
export interface Flags { double_quotes: 'chars' | 'codes' | 'atom' }
const NIL = con('[]'), DECLARE: Omit<Fixity, 'name'> = { priority: 1150, type: 'fx', right: 1149 };
const NOT_STUCK = { at: -1, left: false, why: '' };

class Reader {
  readonly #place: (pos: number) => Position;
  readonly #scan: Generator<Token, void, void>;
  readonly #tokens: Token[] = [];
  #at = 0;
  #vars = new Map<string, Var>();
  /** why the operator at this token could not go on with the term in front of it */
  #stuck = NOT_STUCK;
  /** the name in `:- dynamic p/1.` or `:- table p/1.`, a prefix operator at this one place */
  #declares?: Token;
  readonly operators: Operators;
  readonly flags: Flags;
  constructor(text: string, operators: Operators, flags: Flags) { this.#place = places(text); this.#scan = scan(text); this.operators = operators; this.flags = flags; }

  #token(i = this.#at): Token { while (this.#tokens.length <= i) this.#tokens.push(this.#scan.next().value!); return this.#tokens[i]; }
  get next(): Token { return this.#token(); }
  #take(): Token { const t = this.#token(); this.#at++; return t; }
  fail(message: string, t = this.next): never { throw new SourceError(message, this.place(t)); }
  place(t: Token): Position { return this.#place(t.pos); }
  #expect(kind: TokenKind, what: string = kind): Token {
    if (this.next.kind === kind) return this.#take();
    if (this.#stuck.at === this.#at) this.fail(this.#stuck.why);
    return this.fail(`expected ${what} but found ${this.next.kind === 'end' ? 'a full stop' : this.next.text}`);
  }

  /** the longest term whose priority is at most `max` */
  #expr(max: number): Term {
    this.#stuck = NOT_STUCK;
    let { term, priority } = this.#primary(max);
    for (;;) {
      const t = this.next, op = t.kind === 'name' || t.kind === ',' || t.kind === '|' ? this.operators.other(this.#value(t)) : undefined;
      if (!op) return term;
      if (op.priority > max || priority > op.left!) {
        // Every level that ends here comes by. The innermost one with room for the operator knows best, then the outermost.
        const left = op.priority <= max;
        if (this.#stuck.at !== this.#at || !this.#stuck.left)
          this.#stuck = { at: this.#at, left, why: left ? `the operator ${op.name} allows at most ${op.left} on its left, but the term there has priority ${priority}` : tooHigh(op, max) };
        return term;
      }
      this.#take();
      term = op.right === undefined ? cmp(op.name, term) : cmp(op.name, term, this.#expr(op.right));
      priority = op.priority;
    }
  }
  #primary(max: number): { term: Term; priority: number } {
    const t = this.#take(), found = (term: Term, priority = 0) => ({ term, priority });
    switch (t.kind) {
      case 'number': return found(this.#number(t, 1));
      case 'var': return found(this.#variable(t.text));
      case 'string': return found(this.#quoted(this.#value(t)));
      case '(': return found(this.#inside(1200, ')'));
      case '[': if (this.next.kind !== ']') return found(this.#items()); break;
      case '{': if (this.next.kind !== '}') return found(cmp('{}', this.#inside(1200, '}')));
    }
    const name = this.#name(t);
    if (this.#token(this.#at - 1).open) return found(cmp(name, ...this.#args()));
    if (name === '-' && this.next.kind === 'number') return found(this.#number(this.#take(), -1));
    const op = t === this.#declares ? { ...DECLARE, name } : this.operators.prefix(name);
    if (!op || !this.#startsTerm()) return found(con(name));
    if (op.priority > max) this.fail(tooHigh(op, max), t);
    return found(cmp(name, this.#expr(op.right!)), op.priority);
  }
  /** Can the next token begin the operand of a prefix operator? If not, the operator's name stands for itself, as in [-] or (- = x). */
  #startsTerm(): boolean {
    const t = this.next;
    if (['end', 'eof', ')', ']', '}', ',', '|'].includes(t.kind)) return false;
    if (t.kind !== 'name' || t.open) return true;
    const name = this.#value(t);
    return this.operators.prefix(name) !== undefined || this.operators.other(name) === undefined || name === '-' && this.#token(this.#at + 1).kind === 'number';
  }
  /** a name, or [] and {}, which are names of two marks */
  #name(t: Token): string {
    if (t.kind === 'name') return this.#value(t);
    if (t.kind === '[' || t.kind === '{') return t.kind + this.#take().kind;
    return this.fail(t.kind === 'eof' || t.kind === 'end' ? 'the text ends in the middle of a term' : `a term cannot start with ${t.text}`, t);
  }
  #inside(max: number, close: TokenKind): Term { const t = this.#expr(max); this.#expect(close); return t; }
  #sequence(): Term[] { const out = [this.#expr(999)]; while (this.next.kind === ',') { this.#take(); out.push(this.#expr(999)); } return out; }
  #args(): Term[] { this.#take(); const out = this.#sequence(); this.#expect(')', ', or )'); return out; }
  #items(): Term {
    const items = this.#sequence(), tail = this.next.kind === '|' ? (this.#take(), this.#expr(999)) : NIL;
    this.#expect(']', ', or | or ]');
    return list(items, tail);
  }
  #variable(name: string): Var {
    if (name === '_') return variable(name);
    let v = this.#vars.get(name);
    if (!v) this.#vars.set(name, v = variable(name));
    return v;
  }
  /** the name or the text that a token stands for */
  #value(t: Token): string { return t.text[0] === "'" || t.text[0] === '"' ? unquote(t.text.slice(1, -1), t.text[0], m => this.fail(m, t)) : t.text; }
  #number(t: Token, sign: number): Term {
    const s = t.text;
    if (s.startsWith("0'")) return con(sign * (unquote(s.slice(2), "'", m => this.fail(m, t)).codePointAt(0) ?? this.fail("0' needs a character", t)));
    if (s.includes('.')) this.fail(`${s} is a float, and this engine has none`, t);
    const value = sign * Number(s) || 0;
    if (value < -SMALL || value >= SMALL) this.fail(`${s}: only 28-bit integers here`, t);
    return con(value);
  }
  #quoted(s: string): Term {
    const { double_quotes } = this.flags;
    return double_quotes === 'atom' ? con(s) : list(Array.from(s, c => con(double_quotes === 'chars' ? c : c.codePointAt(0)!)), NIL);
  }

  /** a term and its first token. The variables of one term have nothing to do with those of the next. */
  term(end: 'end' | 'eof'): { term: Term; first: Token } {
    this.#tokens.splice(0, this.#at);
    this.#at = 0;
    this.#vars = new Map();
    const first = this.next, second = first.text === ':-' ? this.#token(1) : first;
    this.#declares = ['dynamic', 'table'].includes(second.text) && !second.open ? second : undefined;
    try {
      const term = this.#expr(1200);
      if (end === 'eof' && this.next.kind === 'end') this.#take();
      this.#expect(end, end === 'eof' ? END : 'a full stop');
      return { term, first };
    } catch (e) { throw e instanceof RangeError ? new SourceError('a term is nested too deeply', this.place(first)) : e; }
  }
  /** Pass over the next token if it is this name. */
  skip(name: string): void { if (this.next.kind === 'name' && this.next.text === name) this.#take(); }
}
const tooHigh = (op: Operator, max: number) => `the operator ${op.name} has priority ${op.priority}, and at most ${max} is allowed here`;
const list = (items: readonly Term[], tail: Term): Term => items.reduceRight<Term>((rest, item) => cmp('.', item, rest), tail);

// ---------------------------------------------------------------------------------------------------- programs and goals
export interface Source {
  readonly clauses: Clause[];
  /** predicates that may have no clauses, with their directives */
  readonly dynamic: { key: string; at: Position }[];
  /** predicates that keep their answers in tables */
  readonly tabled: { key: string; at: Position }[];
  readonly operators: Operators;
  readonly flags: Flags;
}

/** Read the clauses of a program. A directive acts on the text behind it. */
export function readProgram(text: string): Source {
  const operators = new Operators(), flags: Flags = { double_quotes: 'chars' }, reader = new Reader(text, operators, flags);
  const clauses: Clause[] = [], dynamic: Source['dynamic'] = [], tabled: Source['tabled'] = [];
  while (reader.next.kind !== 'eof') {
    const { term, first } = reader.term('end'), at = reader.place(first), key = keyOf(term);
    const fail = (message: string): never => reader.fail(message, first);
    const callable = (t: Term, what: string) => { if (t.type === 'var' || typeof valueOf(t) === 'number') fail(`${what} is a ${t.type === 'var' ? 'variable' : 'number'}`); return t; };
    if (key === '-->/2') fail('grammar rules (-->) are not supported');
    if (key === '?-/1') fail('a program has no queries');
    if (key === ':-/1') for (const d of conjuncts(args(term)[0])) directive(callable(d, 'a directive'), { operators, flags, dynamic, tabled, at, fail });
    else {
      const [head, body] = key === ':-/2' ? args(term) : [term];
      clauses.push({ head: callable(head, 'the head of a clause'), body: body ? conjuncts(body) : [], at });
    }
  }
  return { clauses, dynamic, tabled, operators, flags };
}
/** Read one term, with or without a full stop. */
export function readGoal(text: string, { operators, flags }: Pick<Source, 'operators' | 'flags'> = { operators: new Operators(), flags: { double_quotes: 'chars' } }): Term {
  const reader = new Reader(text, operators, flags);
  reader.skip('?-');
  return reader.term('eof').term;
}
/** the goals of a body: its commas at the top are not goals */
export function conjuncts(t: Term): Term[] {
  const out: Term[] = [];
  for (; keyOf(t) === ',/2'; t = args(t)[1]) out.push(...conjuncts(args(t)[0]));
  return [...out, t];
}
function directive(d: Term, { operators, flags, dynamic, tabled, at, fail }: Omit<Source, 'clauses'> & { at: Position; fail(message: string): never }): void {
  switch (keyOf(d)) {
    case 'op/3': { const mistake = operators.declare(args(d)); if (mistake) fail(`op/3: ${mistake.message}`); return; }
    case 'set_prolog_flag/2': {
      const [flag, value] = args(d).map(valueOf);
      if (flag !== 'double_quotes' || value !== 'chars' && value !== 'codes' && value !== 'atom') return fail('set_prolog_flag/2: only double_quotes can be set, to chars, codes or atom');
      flags.double_quotes = value;
      return;
    }
    case 'dynamic/1': case 'table/1': {
      const { items, tail } = elements(args(d)[0]), all = valueOf(tail) === '[]' ? items : [...items, tail], list = keyOf(d) === 'table/1' ? tabled : dynamic, other = list === tabled ? dynamic : tabled;
      for (const t of all.flatMap(conjuncts)) {
        const [name, arity] = keyOf(t) === '//2' ? args(t).map(valueOf) : [], pattern = list === tabled && t.type === 'cmp' && keyOf(t) !== '//2';
        if (pattern && args(t).some(t => t.type !== 'var')) fail('table/1: only Name/Arity or a pattern such as path(_, _). Tables that keep the best answers (min, max, lattice ...) are not supported');
        if (!pattern && (typeof name !== 'string' || typeof arity !== 'number' || arity < 0 || arity > 255)) fail(`${keyOf(d)}: expected Name/Arity`);
        const key = pattern ? keyOf(t) : `${name}/${arity}`;
        if (other.some(d => d.key === key)) fail(`${key} cannot be dynamic and have tables: the rows of a table would not follow the changes`);
        list.push({ key, at });
      }
      return;
    }
    default: fail(`${keyOf(d)} is not a directive of this system: only op/3, dynamic/1, table/1 and set_prolog_flag/2 are`);
  }
}
