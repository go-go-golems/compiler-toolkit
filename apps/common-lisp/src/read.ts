/** Reader for the ordinary, single-package Common Lisp subset. No read-time evaluation. */
export interface Datum {
  at: string;
  value: string | bigint | Datum[];
}

export function fail(d: Datum, message: string): never {
  throw Error(d.at + ': ' + message);
}

export function symbol(d: Datum): string {
  return typeof d.value === 'string' ? d.value : fail(d, 'expected a symbol');
}

export function list(d: Datum): Datum[] {
  if (d.value === 'NIL') return [];
  return Array.isArray(d.value) ? d.value : fail(d, 'expected a list');
}

export function read(text: string, file: string): Datum[] {
  const forms: Datum[] = [];
  const tokens: { at: string; text: string }[] = [];
  for (const [line, contents] of text.split(/\r\n?|\n/).entries()) {
    for (const match of contents.matchAll(/;.*|[()']|[^\s();']+/g)) {
      if (match[0].startsWith(';')) break;
      tokens.push({ at: `${file}:${line + 1}:${match.index! + 1}`, text: match[0] });
    }
  }
  let i = 0;
  function next(): Datum {
    const { at, text } = tokens[i++];
    if (text === '(') {
      const value: Datum[] = [];
      while (i < tokens.length && tokens[i].text !== ')') {
        if (tokens[i].text !== '.') value.push(next());
        else {
          const marker = tokens[i++];
          if (!value.length || i === tokens.length || tokens[i].text === ')')
            throw Error(at + ': expected a dotted pair');
          value.push({ at: marker.at, value: '.' }, next());
          if (tokens[i]?.text !== ')') throw Error(at + ': expected a dotted pair');
        }
      }
      if (i === tokens.length) throw Error(at + ': missing )');
      i++;
      return { at, value };
    }
    if (text === ')') throw Error(at + ': unexpected )');
    if (text === "'") {
      if (i === tokens.length) throw Error(at + ': expected quoted atom');
      return { at, value: [{ at, value: 'QUOTE' }, next()] };
    }
    if (/^[+-]?\d+$/.test(text)) return { at, value: BigInt(text) };
    if (!/^1[+-]$/.test(text) && !/^:?[A-Za-z!$%&*+\/<=>?@^_~-][A-Za-z0-9!$%&*+.\/<=>?@^_~-]*$/.test(text))
      throw Error(at + ': unsupported token ' + text);
    return { at, value: text.toUpperCase() };
  }
  while (i < tokens.length) forms.push(next());
  return forms;
}
