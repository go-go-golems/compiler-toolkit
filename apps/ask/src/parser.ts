// parser.ts — SQL text to a syntax tree. Every operator is a call by its name, so later stages have three kinds of
// expression to look at: names, literals and calls. Each node knows its place in the text.
import { SqlError } from './model.ts';
import type { Span, Value } from './model.ts';

export type Node = { readonly at: Span } & (
  | { readonly kind: 'name'; readonly name: string; readonly of?: string }
  | { readonly kind: 'literal'; readonly value: Value; readonly real?: boolean }
  | { readonly kind: 'call'; readonly fn: string; readonly args: readonly Node[]; readonly star?: boolean; readonly distinct?: boolean }
);
export interface Named {
  readonly name: string;
  readonly at: Span;
}
export type Item = { readonly star: Span; readonly of?: string } | { readonly expr: Node; readonly alias?: Named };
export interface From {
  readonly source: Named | Select;
  readonly alias: Named;
  /** how it is joined with what stands before it; the first has none */
  readonly join?: 'inner' | 'left';
  readonly on?: Node;
}
export interface Select {
  readonly at: Span;
  readonly with: readonly { readonly name: Named; readonly select: Select }[];
  readonly distinct: boolean;
  /** where DISTINCT and LIMIT stand */
  readonly distinctAt?: Span;
  readonly limitAt?: Span;
  readonly items: readonly Item[];
  readonly from: readonly From[];
  readonly where?: Node;
  readonly group: readonly Node[];
  readonly having?: Node;
  readonly order: readonly { readonly expr: Node; readonly desc: boolean }[];
  readonly limit?: number;
  readonly offset?: number;
}

interface Token {
  readonly kind: 'word' | 'quoted' | 'number' | 'string' | 'symbol' | 'end';
  readonly text: string;
  readonly at: Span;
}
const TOKEN = /(\s+|--[^\n]*|\/\*[^]*?\*\/)|([A-Za-z_][A-Za-z_0-9]*)|("(?:[^"]|"")+"|`[^`]+`|\[[^\]]+\])|((?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)|('(?:[^']|'')*')|(\|\||<>|!=|<=|>=|==|[-+*/%(),.;=<>])/y;

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  TOKEN.lastIndex = 0;
  for (let start = 0; start < text.length; start = TOKEN.lastIndex) {
    const m = TOKEN.exec(text);
    if (!m) throw new SqlError(text[start] === "'" ? 'this text has no closing quote' : `did not expect ${text[start]}`, { start, end: start + 1 });
    const at = { start, end: TOKEN.lastIndex };
    if (m[2]) tokens.push({ kind: 'word', text: m[2].toLowerCase(), at });
    else if (m[3]) tokens.push({ kind: 'quoted', text: m[3].slice(1, -1).replaceAll('""', '"').toLowerCase(), at });
    else if (m[4]) tokens.push({ kind: 'number', text: m[4], at });
    else if (m[5]) tokens.push({ kind: 'string', text: m[5].slice(1, -1).replaceAll("''", "'"), at });
    else if (m[6]) tokens.push({ kind: 'symbol', text: m[6] === '==' ? '=' : m[6] === '!=' ? '<>' : m[6], at });
  }
  tokens.push({ kind: 'end', text: 'the end', at: { start: text.length, end: text.length } });
  return tokens;
}

/** Words that end an expression or a table name, so they cannot be an alias without AS. */
const RESERVED = new Set(('select from where group having order limit offset join inner left outer cross on as and or not in is like between ' +
  'case when then else end null distinct union by asc desc with cast').split(' '));

export function parse(text: string): Select {
  const tokens = tokenize(text);
  let i = 0;
  const peek = () => tokens[i];
  const is = (word: string) => peek().text === word && (peek().kind === 'word' || peek().kind === 'symbol');
  const take = (word: string) => is(word) && !!++i;
  const fail = (message: string, at = peek().at): never => { throw new SqlError(message, at); };
  const expect = (word: string) => { if (!take(word)) fail(`expected ${word.toUpperCase()}, not ${peek().text}`); };
  const upTo = (start: number): Span => ({ start, end: tokens[i - 1].at.end });
  const from = (start: number, node: Omit<Extract<Node, { kind: 'call' }>, 'at' | 'kind'>): Node => ({ kind: 'call', ...node, at: upTo(start) });
  const named = (): Named => {
    const t = peek();
    if (t.kind !== 'quoted' && (t.kind !== 'word' || RESERVED.has(t.text))) fail(`expected a name, not ${t.text}`);
    i++;
    return { name: t.text, at: t.at };
  };
  const list = <T>(item: () => T): T[] => { const all = [item()]; while (take(',')) all.push(item()); return all; };
  const natural = (): number => {
    const t = peek();
    if (t.kind !== 'number' || !Number.isSafeInteger(Number(t.text))) fail('expected a whole number');
    i++;
    return Number(t.text);
  };

  function atom(): Node {
    const t = peek(), { start } = t.at;
    if (take('(')) {
      if (is('select')) fail('a query inside an expression is not supported: join it instead');
      const e = expression();
      expect(')');
      return e;
    }
    if (take('-')) {
      const e = atom();
      return e.kind === 'literal' && typeof e.value === 'number' ? { ...e, value: -e.value, at: upTo(start) } : from(start, { fn: 'neg', args: [e] });
    }
    if (take('+')) return atom();
    if (t.kind === 'number') {
      i++;
      const value = Number(t.text), real = /[.eE]/.test(t.text);
      if (!real && !Number.isSafeInteger(value)) fail('this INTEGER is outside ±(2^53 - 1)', t.at);
      return { kind: 'literal', value, real, at: t.at };
    }
    if (t.kind === 'string') { i++; return { kind: 'literal', value: t.text, at: t.at }; }
    if (t.kind === 'word' && ['null', 'true', 'false'].includes(t.text)) { i++; return { kind: 'literal', value: t.text === 'null' ? null : t.text === 'true', at: t.at }; }
    if (take('case')) return cases(start);
    if (take('cast')) {
      expect('(');
      const e = expression();
      expect('as');
      const { name, at } = named();
      expect(')');
      const to = /int/.test(name) ? 'integer' : /real|float|double|numeric/.test(name) ? 'real' : /text|char/.test(name) ? 'text' : fail('expected INTEGER, REAL or TEXT', at);
      return from(start, { fn: `cast ${to}`, args: [e] });
    }
    const name = named();
    if (take('(')) {
      if (take('*')) { expect(')'); return from(start, { fn: name.name, args: [], star: true }); }
      const distinct = take('distinct');
      const args = is(')') ? [] : list(expression);
      expect(')');
      return from(start, { fn: name.name, args, distinct });
    }
    return take('.') ? { kind: 'name', of: name.name, name: named().name, at: upTo(start) } : { kind: 'name', name: name.name, at: name.at };
  }
  function cases(start: number): Node {
    const subject = is('when') ? null : expression();
    const args: Node[] = [];
    while (take('when')) {
      const c = expression();
      args.push(subject ? { kind: 'call', fn: '=', args: [subject, c], at: c.at } : c);
      expect('then');
      args.push(expression());
    }
    if (!args.length) fail('expected WHEN');
    args.push(take('else') ? expression() : { kind: 'literal', value: null, at: peek().at });
    expect('end');
    return from(start, { fn: 'case', args });
  }
  const binary = (operand: () => Node, ...names: string[]) => (): Node => {
    let left = operand();
    for (;;) {
      const fn = names.find(is);
      if (!fn) return left;
      i++;
      left = from(left.at.start, { fn, args: [left, operand()] });
    }
  };
  const joined = binary(atom, '||');
  const product = binary(joined, '*', '/', '%');
  const sum = binary(product, '+', '-');
  const relation = binary(sum, '<', '<=', '>', '>=');
  function equality(): Node {
    let left = relation();
    const { start } = left.at;
    for (;;) {
      if (take('=')) left = from(start, { fn: '=', args: [left, relation()] });
      else if (take('<>')) left = from(start, { fn: '<>', args: [left, relation()] });
      else if (take('is')) {
        const no = take('not');
        expect('null');
        left = from(start, { fn: 'is null', args: [left] });
        if (no) left = from(start, { fn: 'not', args: [left] });
      } else {
        const no = is('not') && ['in', 'like', 'between'].includes(tokens[i + 1].text) && !!++i;
        const subject = left;
        if (take('like')) left = from(start, { fn: 'like', args: [subject, relation()] });
        else if (take('between')) {
          const low = relation();
          expect('and');
          const high = relation();
          left = from(start, { fn: 'and', args: [from(start, { fn: '>=', args: [subject, low] }), from(start, { fn: '<=', args: [subject, high] })] });
        } else if (take('in')) {
          expect('(');
          if (is('select')) fail('IN with a query is not supported: join it instead');
          const values = list(expression);
          expect(')');
          left = from(start, { fn: 'or', args: values.map(v => ({ kind: 'call', fn: '=', args: [subject, v], at: v.at })) });
        } else return left;
        if (no) left = from(start, { fn: 'not', args: [left] });
      }
    }
  }
  function negation(): Node {
    const { start } = peek().at;
    return take('not') ? from(start, { fn: 'not', args: [negation()] }) : equality();
  }
  const conjunction = binary(negation, 'and');
  const expression: () => Node = binary(conjunction, 'or');

  const aliasOf = (otherwise?: Named): Named => (take('as') || peek().kind === 'quoted' || (peek().kind === 'word' && !RESERVED.has(peek().text)) ? named() : otherwise ?? fail('expected AS and a name for this query'));
  function table(join?: From['join']): From {
    const { start } = peek().at;
    if (take('(')) {
      const source = select();
      expect(')');
      return { source: { ...source, at: upTo(start) }, alias: aliasOf(), join };
    }
    const source = named();
    return { source, alias: aliasOf(source), join };
  }
  function tables(): From[] {
    const all = [table()];
    for (;;) {
      if (take(',')) { all.push(table('inner')); continue; }
      const cross = take('cross'), left = !cross && take('left');
      if (left) take('outer'); else if (!cross) take('inner');
      if (!take('join')) {
        if (cross || left) expect('join');
        return all;
      }
      const t = table(left ? 'left' : 'inner');
      if (!cross) { if (left) expect('on'); all.push({ ...t, on: left || take('on') ? expression() : undefined }); } else all.push(t);
    }
  }
  function item(): Item {
    const t = peek();
    if (take('*')) return { star: t.at };
    if (t.kind === 'word' && tokens[i + 1].text === '.' && tokens[i + 2].text === '*') { i += 3; return { star: upTo(t.at.start), of: t.text }; }
    const expr = expression();
    const alias = is('as') || peek().kind === 'quoted' || (peek().kind === 'word' && !RESERVED.has(peek().text)) ? aliasOf() : undefined;
    return { expr, alias };
  }
  function select(): Select {
    const { start } = peek().at;
    const withs: { name: Named; select: Select }[] = [];
    if (take('with')) {
      if (is('recursive')) fail('WITH RECURSIVE is not supported');
      withs.push(...list(() => {
        const name = named();
        expect('as');
        expect('(');
        const select_ = select();
        expect(')');
        return { name, select: select_ };
      }));
    }
    expect('select');
    const distinctAt = is('distinct') ? peek().at : undefined, distinct = take('distinct');
    const items = list(item);
    const sources = take('from') ? tables() : [];
    const where = take('where') ? expression() : undefined;
    const group = take('group') ? (expect('by'), list(expression)) : [];
    const having = take('having') ? expression() : undefined;
    const order = take('order') ? (expect('by'), list(() => { const expr = expression(); const desc = take('desc'); if (!desc) take('asc'); return { expr, desc }; })) : [];
    const limits = peek().at.start;
    const limit = take('limit') ? natural() : undefined;
    const offset = take('offset') ? natural() : undefined;
    const limitAt = limit === undefined && offset === undefined ? undefined : upTo(limits);
    if (is('union')) fail('UNION is not supported');
    return { at: upTo(start), with: withs, distinct, items, from: sources, where, group, having, order, limit, offset, distinctAt, limitAt };
  }
  const query = select();
  take(';');
  if (peek().kind !== 'end') fail(`did not expect ${peek().text}`);
  return query;
}
