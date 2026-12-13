import { fail, identifier } from './reader.ts';
import type { Atom, Datum } from './reader.ts';
import type { Expr } from './core.ts';

export function constants() {
  const symbols: string[] = [], strings: string[] = [];
  function intern(pool: string[], text: string) {
    const i = pool.indexOf(text);
    return i < 0 ? pool.push(text) - 1 : i;
  }

  function literal({ text, at }: Atom): Expr | undefined {
    if (/^[+-]?\d+$/.test(text)) {
      const value = Number(text);
      if ((value | 0) !== value) fail(at, 'integer outside signed 32-bit range');
      return { kind: 'literal', value, at };
    }
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text))
      return { kind: 'constant', tag: 'real', value: Number(text), at };
    if (/^#(t(rue)?|f(alse)?)$/i.test(text)) return { kind: 'literal', value: /^#t/i.test(text), at };
    if (text.startsWith('"')) {
      let s: string;
      try { s = JSON.parse(text); } catch { return fail(at, 'unsupported string escape'); }
      return { kind: 'constant', tag: 'string', value: intern(strings, s), at };
    }
  }

  function quote(d: Datum): Expr {
    const { at } = d;
    if ('text' in d)
      return literal(d) ?? { kind: 'constant', tag: 'symbol', value: intern(symbols, identifier(d).text), at };
    const xs = d.items;
    const dot = xs.findIndex(x => 'text' in x && x.text === '.');
    if (dot >= 0 && (!dot || dot !== xs.length - 2)) fail(at, 'expected one dotted tail');
    let result: Expr = dot >= 0 ? quote(xs[dot + 1]) : { kind: 'constant', tag: 'empty', value: 0, at };
    for (let i = (dot >= 0 ? dot : xs.length) - 1; i >= 0; --i)
      result = { kind: 'primitive', name: 'cons', args: [quote(xs[i]), result], at };
    return result;
  }
  return { symbols, strings, literal, quote };
}
