// Lower-case symbols, exact integers and quoted strings occupy disjoint domains.
export interface Quoted { readonly text: string }
export type Value = string | bigint | Quoted;
export type Row = readonly Value[];

export function string(text: string): Quoted {
  if (typeof text !== 'string') throw Error('expected string text');
  return Object.freeze({ text });
}

export function integer(text: string | bigint): bigint {
  if (typeof text === 'bigint') return text;
  if (typeof text !== 'string' || !/^[+-]?[0-9]+$/.test(text)) throw Error('expected signed integer');
  return BigInt(text);
}

export function copyValue(value: Value): Value {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'string' && /^[a-z][A-Za-z_0-9]*$/.test(value)) return value;
  if (typeof value === 'object' && value !== null) return string(value.text);
  throw Error('expected symbol, quoted string or bigint');
}

/**
 * What the last column of a relation holds for each combination of the others: the best value that a match gives, or the
 * sum over all matches. `count(Y)` adds 1 for each match.
 */
export type Aggregate = 'min' | 'max' | 'sum';
type Term = Value | { variable: string };
interface Atom {
  name: string;
  terms: Term[];
  /** the last column of a head, and what each match gives for it: these, added up. `terms` has the other columns. */
  last?: { kind: Aggregate | 'count'; sum: Term[] };
  negated: boolean;
  start: number;
  end: number;
}
export interface Clause { head: Atom; body: Atom[] }

export function parse(source: string): Clause[] {
  const pattern = /\s+|%[^\r\n]*|[A-Za-z][A-Za-z0-9_]*|[+-]?\d+|"(?:[^"\\\r\n]|\\.)*"|:-|[(),.+]/y;
  let offset = 0, start = 0, token = '';
  function problem(message: string): never {
    throw Error(message + ' at offset ' + start);
  }
  function read() {
    for (;;) {
      start = offset;
      if (start === source.length) { token = ''; return; }
      pattern.lastIndex = offset;
      const match = pattern.exec(source);
      if (!match) problem('invalid token');
      token = match[0];
      offset = pattern.lastIndex;
      if (!/^[%\s]/.test(token)) return;
    }
  }
  function take(symbol: string) {
    if (token !== symbol) return false;
    read();
    return true;
  }
  function expect(symbol: string) {
    if (!take(symbol)) problem('expected ' + symbol);
  }
  function term(): Term {
    const text = token;
    let value: Term;
    if (/^[A-Z]/.test(text)) value = { variable: text };
    else if (/^[a-z]/.test(text)) value = text;
    else if (/^[+\d-]/.test(text)) value = integer(text);
    else if (text.startsWith('"')) {
      try { value = string(JSON.parse(text)); }
      catch { problem('invalid quoted string'); }
    } else problem('expected term');
    read();
    return value;
  }
  function atom(head = false): Atom {
    const at = start, terms: Term[] = [];
    let name = token, negated = false, last: Atom['last'];
    if (!/^[a-z]/.test(name)) problem('expected predicate');
    read();
    if (name === 'not' && /^[a-z]/.test(token)) {                    // `not(X)` is an ordinary relation
      if (head) problem('a head cannot be negated');
      [name, negated] = [token, true];
      read();
    }
    expect('(');
    do {
      if (last) problem(`${last.kind}(…) must be the last column`);
      const kind = token, first = term();
      if (!/^(min|max|sum|count)$/.test(kind) || token !== '(') { terms.push(first); continue; }
      if (!head) problem(`${kind}(…) belongs in the head of a rule`);
      read();
      const sum = [term()];
      while (take('+') || /^[+-]\d/.test(token)) sum.push(term());   // `C+1` is read as C and +1
      if (kind === 'count' && sum.length > 1) problem('count(…) takes one term');
      expect(')');
      last = { kind: kind as Aggregate, sum };
    } while (take(','));
    const end = offset;
    expect(')');
    return { name, terms, last, negated, start: at, end };
  }
  const clauses: Clause[] = [];
  read();
  while (token) {
    const head = atom(true), body: Atom[] = [];
    if (take(':-')) do body.push(atom()); while (take(','));
    else if (head.last) problem(`a fact has no ${head.last.kind}(…)`);
    expect('.');
    clauses.push({ head, body });
  }
  return clauses;
}
