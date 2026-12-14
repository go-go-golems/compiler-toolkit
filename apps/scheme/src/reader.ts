/** An identifier keeps its spelling and a lexical key. Expansion may introduce a new key. */
export interface Atom { at: string; text: string; key: string }
export interface Form { at: string; items: Datum[]; vector?: 'vector' | 'bytevector' }
export type Datum = Atom | Form;

export function fail(at: string, reason: string): never {
  throw new Error(at + ': ' + reason);
}

export function list(d: Datum): Datum[] {
  return 'items' in d ? d.items : fail(d.at, 'expected a list');
}

export function identifier(d: Datum): Atom {
  if ('text' in d && /^[a-z!$%&*+./:<=>?@^_~-][a-z0-9!$%&*+./:<=>?@^_~-]*$/i.test(d.text) &&
      d.text !== '.' && !/^[+-]?\d/.test(d.text)) return d;
  return fail(d.at, 'expected an identifier');
}

export function read(source: string, file = '<input>'): Datum[] {
  const root: Form = { at: file + ':1:1', items: [] };
  const stack = [root];
  const quotes: { text: string; at: string }[] = [];
  const prefixes = new Map([["'", 'quote'], ['`', 'quasiquote'], [',', 'unquote'], [',@', 'unquote-splicing']]);
  for (const [line, text] of source.split(/\r\n?|\n/).entries()) {
    for (const match of text.matchAll(/;.*|,@|#\\(?:[a-zA-Z][^\s();'`,"]*|.)|#(?:u8)?\(|[()'`,]|"(?:\\.|[^"\\])*"|["]|[^\s();'`,"]+/gu)) {
      const token = match[0], at = `${file}:${line + 1}:${match.index! + 1}`;
      if (token.startsWith(';')) break;
      if (token === '"') fail(at, 'unterminated string');
      const prefix = prefixes.get(token);
      if (prefix) { quotes.push({ text: prefix, at }); continue; }
      if (token === ')') {
        if (quotes.length) fail(quotes[0].at, 'missing quoted datum');
        if (stack.length === 1) fail(at, 'unexpected )');
        stack.pop();
        continue;
      }
      const parent = stack[stack.length - 1];
      const datum: Datum = token === '(' ? { at, items: [] } :
        token === '#(' || token === '#u8(' ? { at, items: [], vector: token === '#(' ? 'vector' : 'bytevector' } :
        { text: token, key: token, at };
      if ('items' in datum) stack.push(datum);
      let quoted: Datum = datum;
      while (quotes.length) {
        const { text, at } = quotes.pop()!;
        quoted = { at, items: [{ text, key: text, at }, quoted] };
      }
      parent.items.push(quoted);
    }
  }
  if (quotes.length) fail(quotes[0].at, 'missing quoted datum');
  if (stack.length !== 1) fail(stack[stack.length - 1].at, 'missing )');
  return root.items;
}
