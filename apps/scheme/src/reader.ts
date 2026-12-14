/** An identifier keeps its spelling and a lexical key. Expansion may introduce a new key. */
export interface Atom { escaped?: boolean; ref?: string; labels?: string[]; at: string; text: string; key: string }
export interface Form { labels?: string[]; at: string; items: Datum[]; vector?: 'vector' | 'bytevector' }
export type Datum = Atom | Form;

export function fail(at: string, reason: string): never {
  throw new Error(at + ': ' + reason);
}

export function list(d: Datum): Datum[] {
  return 'items' in d ? d.items : fail(d.at, 'expected a list');
}

export function identifier(d: Datum): Atom {
  if ('text' in d && d.escaped) return d;
  if ('text' in d && /^[a-z!$%&*+./:<=>?@^_~-][a-z0-9!$%&*+./:<=>?@^_~-]*$/i.test(d.text) &&
      d.text !== '.' && !/^[+-]?\d/.test(d.text)) return d;
  return fail(d.at, 'expected an identifier');
}

/** The compiler reads a file to completion. An input port calls next once
 * per read. Both paths retain source positions and fold directives. */
export class Reader {
  declare readonly source: string;
  declare readonly file: string;
  pos = 0;
  fold = false;
  private line = 1;
  private start = 0;
  private scanned = 0;

  constructor(source: string, file = '<input>') {
    this.source = source;
    this.file = file;
  }

  private location() {
    while (this.scanned < this.pos) {
      const ch = this.source[this.scanned++];
      if (ch === '\n' || ch === '\r') {
        if (ch !== '\n' || this.source[this.scanned - 2] !== '\r') this.line++;
        this.start = this.scanned;
      }
    }
    return this.file + ':' + this.line + ':' + (this.pos - this.start + 1);
  }
  private skip() {
    const s = this.source;
    while (this.pos < s.length) {
      const ch = s[this.pos];
      if (/\s/.test(ch)) { this.pos++; continue; }
      if (ch === ';') {
        while (this.pos < s.length && !/[\r\n]/.test(s[this.pos])) this.pos++;
      } else if (s.startsWith('#|', this.pos)) {
        const at = this.location();
        this.pos += 2;
        let depth = 1;
        while (depth) {
          if (this.pos === s.length) fail(at, 'unterminated block comment');
          if (s.startsWith('#|', this.pos)) { this.pos += 2; depth++; }
          else if (s.startsWith('|#', this.pos)) { this.pos += 2; depth--; }
          else this.pos++;
        }
      } else if (s.startsWith('#;', this.pos)) {
        this.pos += 2;
        const d = this.next();
        if (!d || isDot(d)) fail(this.location(), 'expected a commented datum');
      } else if (s.startsWith('#!fold-case', this.pos)) {
        this.fold = true;
        this.pos += '#!fold-case'.length;
      } else if (s.startsWith('#!no-fold-case', this.pos)) {
        this.fold = false;
        this.pos += '#!no-fold-case'.length;
      } else break;
    }
  }
  private delimited(end: string, at: string): string {
    const s = this.source;
    let out = '';
    while (this.pos < s.length) {
      const c = s[this.pos++];
      if (c === end) return out;
      if (c !== '\\') { out += c; continue; }
      const continuation = /^[ \t]*(?:\r\n?|\n)[ \t]*/.exec(s.slice(this.pos));
      if (continuation) { this.pos += continuation[0].length; continue; }
      const e = s[this.pos++];
      if (e === 'x') {
        const hex = /^([a-f0-9]+);/i.exec(s.slice(this.pos));
        if (!hex) fail(at, 'expected a hexadecimal escape');
        const cp = parseInt(hex[1], 16);
        if (cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) fail(at, 'expected a Unicode scalar');
        out += String.fromCodePoint(cp);
        this.pos += hex[0].length;
      } else {
        const escaped = escapes.get(e);
        if (escaped === undefined) fail(at, 'unsupported string escape');
        out += escaped;
      }
    }
    return fail(at, end === '"' ? 'unterminated string' : 'unterminated identifier');
  }
  next(): Datum | undefined {
    this.skip();
    const s = this.source;
    if (this.pos >= s.length) return;
    const at = this.location();
    const label = s[this.pos] === '#' && /^#(\d+)([=#])/.exec(s.slice(this.pos));
    if (label) {
      this.pos += label[0].length;
      if (label[2] === '#') return { text: label[0], key: label[0], at, ref: label[1] };
      const item = this.next();
      if (!item) fail(at, 'expected a labeled datum');
      return { ...item, labels: [label[1], ...(item.labels ?? [])] };
    }
    const c = s[this.pos++];
    if (c === ')') fail(at, 'unexpected )');
    const prefix = prefixes.get(c);
    if (prefix) {
      const name = c === ',' && s[this.pos] === '@' ? (this.pos++, 'unquote-splicing') : prefix;
      const item = this.next();
      if (!item) fail(at, 'missing quoted datum');
      return { at, items: [{ text: name, key: name, at }, item] };
    }
    const vector = c !== '#' ? undefined : s[this.pos] === '(' ? 'vector' :
      s.startsWith('u8(', this.pos) ? 'bytevector' : undefined;
    if (c === '(' || vector) {
      if (vector) this.pos += vector === 'vector' ? 1 : 3;
      const items: Datum[] = [];
      for (;;) {
        this.skip();
        if (s[this.pos] === ')') { this.pos++; break; }
        const item = this.next();
        if (!item) fail(at, 'missing )');
        items.push(item);
      }
      const dot = items.findIndex(isDot);
      if (dot >= 0 && (vector || dot === 0 || dot !== items.length - 2 || isDot(items[dot + 1])))
        fail(at, 'expected one dotted tail');
      return vector ? { at, items, vector } : { at, items };
    }
    if (c === '"' || c === '|') {
      const value = this.delimited(c, at);
      const text = c === '"' ? JSON.stringify(value) : value;
      return c === '|' ? { at, text, key: text, escaped: true } : { at, text, key: text };
    }
    const first = this.pos - 1;
    if (c === '#' && s[this.pos] === '\\') {
      this.pos++;
      if (this.pos === s.length) fail(at, 'expected a character');
      const cp = s.codePointAt(this.pos)!;
      this.pos += cp > 0xffff ? 2 : 1;
      if (!/[a-z]/i.test(String.fromCodePoint(cp))) {
        const text = s.slice(first, this.pos);
        return { at, text, key: text };
      }
    }
    while (this.pos < s.length && !/[\s();'`,"|]/.test(s[this.pos])) this.pos++;
    const raw = s.slice(first, this.pos);
    const text = this.fold && !raw.startsWith('#\\') ? raw.toLowerCase() : raw;
    return { at, text, key: text };
  }
}

const escapes = new Map([['a', '\x07'], ['b', '\b'], ['t', '\t'], ['n', '\n'], ['r', '\r'],
  ['"', '"'], ['|', '|'], ['\\', '\\']]);
const prefixes = new Map([["'", 'quote'], ['`', 'quasiquote'], [',', 'unquote']]);
export function isDot(d: Datum) { return 'text' in d && !d.escaped && d.text === '.'; }

export function read(source: string, file = '<input>'): Datum[] {
  const reader = new Reader(source, file), result: Datum[] = [];
  for (let d = reader.next(); d; d = reader.next()) result.push(d);
  return result;
}
