/** An identifier keeps its spelling and a lexical key. Expansion may introduce a new key. */
export interface Atom { at: string; text: string; key: string }
export interface Form { at: string; items: Datum[] }
export type Datum = Atom | Form;

export function fail(at: string, reason: string): never {
  throw new Error(at + ': ' + reason);
}

export function list(d: Datum): Datum[] {
  return 'items' in d ? d.items : fail(d.at, 'expected a list');
}

export function identifier(d: Datum): Atom {
  if ('text' in d && /^[a-z!$%&*+./:<=>?@^_~-][a-z0-9!$%&*+./:<=>?@^_~-]*$/i.test(d.text) &&
      d.text !== '.' && d.text !== '...' && !/^[+-]?\d/.test(d.text)) return d;
  return fail(d.at, 'expected an identifier');
}

export function read(source: string, file = '<input>'): Datum[] {
  const root: Form = { at: file + ':1:1', items: [] };
  const stack = [root];
  const quotes: string[] = [];
  for (const [line, text] of source.split(/\r\n?|\n/).entries()) {
    for (const match of text.matchAll(/;.*|[()']|"(?:\\.|[^"\\])*"|["]|[^\s();'"]+/g)) {
      const token = match[0], at = `${file}:${line + 1}:${match.index! + 1}`;
      if (token.startsWith(';')) break;
      if (token === '"') fail(at, 'unterminated string');
      if (token === "'") { quotes.push(at); continue; }
      if (token === ')') {
        if (quotes.length) fail(quotes[0], 'missing quoted datum');
        if (stack.length === 1) fail(at, 'unexpected )');
        stack.pop();
        continue;
      }
      const parent = stack[stack.length - 1];
      const datum: Datum = token === '(' ? { at, items: [] } : { text: token, key: token, at };
      if ('items' in datum) stack.push(datum);
      let quoted: Datum = datum;
      while (quotes.length) {
        const loc = quotes.pop()!;
        quoted = { at: loc, items: [{ text: 'quote', key: 'quote', at: loc }, quoted] };
      }
      parent.items.push(quoted);
    }
  }
  if (quotes.length) fail(quotes[0], 'missing quoted datum');
  if (stack.length !== 1) fail(stack[stack.length - 1].at, 'missing )');
  return root.items;
}
