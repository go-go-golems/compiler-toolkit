/** Reader for the ordinary, single-package Common Lisp subset. No read-time evaluation. */
export type TextLiteral = { character: string } | { string: string };
export interface Datum {
  at: string;
  value: string | bigint | TextLiteral | Datum[];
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
  const tokens: { at: string; text: string; literal?: TextLiteral }[] = [];
  const input = [...text.replace(/\r\n?/g, '\n')];
  let line = 1, column = 1, cursor = 0;
  const take = () => {
    const c = input[cursor++];
    if (c === '\n') { line++; column = 1; }
    else column++;
    return c;
  };
  const names = new Map([['SPACE', ' '], ['NEWLINE', '\n'], ['LINEFEED', '\n'], ['TAB', '\t'],
    ['RETURN', '\r'], ['PAGE', '\f'], ['BACKSPACE', '\b'], ['RUBOUT', '\x7f']]);
  const more = () => cursor < input.length && !/[\s();"']/.test(input[cursor]);
  while (cursor < input.length) {
    const at = file + ':' + line + ':' + column;
    const c = take();
    if (/\s/.test(c)) continue;
    if (c === ';') {
      while (cursor < input.length && take() !== '\n') {}
    } else if (c === '"') {
      let value = '';
      while (cursor < input.length && input[cursor] !== '"') {
        if (input[cursor] === '\\') take();
        if (cursor < input.length) value += take();
      }
      if (cursor === input.length) throw Error(at + ': expected closing quote');
      take();
      tokens.push({ at, text: '', literal: { string: value } });
    } else if (c === '#' && input[cursor] === '\\') {
      take();
      if (cursor === input.length) throw Error(at + ': expected a character');
      const start = cursor;
      take();
      if (!/[\s();"']/.test(input[start])) while (more()) take();
      const name = input.slice(start, cursor).join('');
      const value = cursor === start + 1 ? name : names.get(name.toUpperCase());
      if (!value) throw Error(at + ': unsupported token #\\' + name);
      tokens.push({ at, text: '', literal: { character: value } });
    } else {
      let token = c;
      if (!/[()']/.test(c)) while (more()) token += take();
      tokens.push({ at, text: token });
    }
  }
  let i = 0;
  function next(): Datum {
    const { at, text, literal } = tokens[i++];
    if (literal) return { at, value: literal };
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
