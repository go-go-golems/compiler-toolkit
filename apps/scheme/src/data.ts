import { parseNumber } from './numeric-syntax.ts';
import type { Numeric } from './numeric-syntax.ts';
import { characterNames } from './values.ts';
import { fail, identifier } from './reader.ts';
import type { Atom, Datum } from './reader.ts';
import type { Expr } from './core.ts';

export function constants(derived: (name: string, at: string) => Expr) {
  const texts: string[] = [''];
  function intern(pool: string[], text: string) {
    const i = pool.indexOf(text);
    return i < 0 ? pool.push(text) - 1 : i;
  }

  function numeric(n: Numeric, at: string): Expr {
    if (typeof n === 'number') return { kind: 'constant', tag: 'real', value: n, at };
    if (typeof n === 'bigint') {
      const value = Number(n);
      if ((value | 0) === value) return { kind: 'literal', value, at };
      const digits: Expr[] = [];
      for (let m = n < 0n ? -n : n; m; m >>= 15n)
        digits.push({ kind: 'literal', value: Number(m & 32767n), at });
      const payload: Expr = { kind: 'primitive', name: 'list',
        args: [{ kind: 'literal', value: n < 0n, at }, ...digits], at };
      return { kind: 'primitive', name: '%big', args: [payload], at };
    }
    const [a, b] = 'real' in n ? [n.real, n.imag] : [n.numerator, n.denominator];
    const pair: Expr = { kind: 'primitive', name: 'cons', args: [numeric(a, at), numeric(b, at)], at };
    return { kind: 'primitive', name: 'real' in n ? '%rect' : '%ratio', args: [pair], at };
  }

  function literal({ text, at }: Atom): Expr | undefined {
    if (text.startsWith('#\\')) {
      const name = text.slice(2);
      const value = [...name].length === 1 ? name.codePointAt(0) :
        /^x[0-9a-f]+$/i.test(name) ? parseInt(name.slice(1), 16) : characterNames.get(name);
      if (value === undefined || value > 0x10ffff || (value >= 0xd800 && value <= 0xdfff))
        fail(at, 'expected a Unicode scalar character');
      return { kind: 'constant', tag: 'character', value, at };
    }
    if (/^[+#.0-9-]/.test(text)) {
      const value = parseNumber(text);
      if (value !== undefined) return numeric(value, at);
    }
    if (/^#(t(rue)?|f(alse)?)$/i.test(text)) return { kind: 'literal', value: /^#t/i.test(text), at };
    if (text.startsWith('"')) {
      let s: string;
      try { s = JSON.parse(text); } catch { return fail(at, 'unsupported string escape'); }
      return { kind: 'constant', tag: 'string', value: intern(texts, s), at };
    }
  }

  // At depth zero every item is data. An unquote at depth one re-enters
  // expression expansion. Further nested templates preserve it as data.
  function template(d: Datum, depth: number, expand?: (d: Datum) => Expr, append?: (at: string) => Expr): Expr {
    const { at } = d;
    if ('text' in d)
      return literal(d) ?? { kind: 'constant', tag: 'symbol', value: intern(texts, identifier(d).text), at };
    if (d.vector) {
      const items = template({ at, items: d.items }, depth, expand, append);
      return { kind: 'call', operator: derived('list->' + d.vector, at), args: [items], at };
    }
    const xs = d.items;
    const head = xs.length && 'text' in xs[0] ? xs[0].text : '';
    if (depth && (head === 'unquote' || head === 'unquote-splicing' || head === 'quasiquote')) {
      if (xs.length !== 2) fail(at, head + ' expects one operand');
      depth += head === 'quasiquote' ? 1 : -1;
      if (!depth) {
        if (head === 'unquote-splicing') fail(at, 'splicing requires a list element');
        return expand!(xs[1]);
      }
    }
    const visit = (x: Datum) => template(x, depth, expand, append);
    const dot = xs.findIndex(x => 'text' in x && x.text === '.');
    if (dot >= 0 && (!dot || dot !== xs.length - 2)) fail(at, 'expected one dotted tail');
    let result: Expr = dot >= 0 ? visit(xs[dot + 1]) : { kind: 'constant', tag: 'empty', value: 0, at };
    for (let i = (dot >= 0 ? dot : xs.length) - 1; i >= 0; --i) {
      const item = xs[i];
      const op = 'items' in item && item.items[0];
      if (depth === 1 && op && 'text' in op && op.text === 'unquote-splicing' && 'items' in item) {
        if (item.items.length !== 2) fail(item.at, 'unquote-splicing expects one operand');
        result = { kind: 'call', operator: append!(item.at), args: [expand!(item.items[1]), result], at: item.at };
      } else result = { kind: 'primitive', name: 'cons', args: [visit(item), result], at };
    }
    return result;
  }
  return { texts, literal, quote: (d: Datum) => template(d, 0), template };
}
