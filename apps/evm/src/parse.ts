// Tokens double as source locations. A token identifies one occurrence, so
// later stages can attach bindings without mutating the cached syntax tree.
export type Token = { text: string; at: string; bytes?: Uint8Array };
export type Literal = { kind: 'literal'; token: Token };
export type Expr = Literal | { kind: 'read'; token: Token } | { kind: 'call'; token: Token; args: Expr[] };
export type FunctionDecl = { kind: 'function'; token: Token; args: Token[]; results: Token[]; body: Block };
export type Statement =
  | FunctionDecl
  | { kind: 'let' | 'assign'; token: Token; targets: Token[]; value?: Expr }
  | { kind: 'expr'; token: Token; value: Expr }
  | { kind: 'block'; token: Token; body: Block }
  | { kind: 'if'; token: Token; condition: Expr; body: Block }
  | { kind: 'switch'; token: Token; value: Expr; cases: { key: Token; body: Block }[]; otherwise?: Block }
  | { kind: 'for'; token: Token; init: Block; condition: Expr; post: Block; body: Block }
  | { kind: 'break' | 'continue' | 'leave'; token: Token };
export type Block = Statement[];
export type Data = { name: string; at: string; bytes: Uint8Array };
export type YulObject = { name: string; at: string; code: Block; parts: (YulObject | Data)[] };

export function fail(at: string, message: string): never {
  throw new Error(at + ': ' + message);
}

export const STACK_LIMIT = 1024;
export const IMAGE_LIMIT = 0xffff; // All symbolic addresses and lengths fit PUSH2.
// Measured through the complete compiler for nested calls, blocks and objects.
const NESTING_LIMIT = 256;
const reserved = new Set('let function if switch case default for break continue leave true false'.split(' '));
const escapes = new Map([['n', 10], ['r', 13], ['t', 9], ['"', 34], ["'", 39], ['\\', 92]]);

function lexer(source: string) {
  let pos = 0, line = 1, start = 0;
  const location = () => line + ':' + (pos - start + 1);
  function take() {
    const ch = source[pos++];
    if (ch === '\n' || (ch === '\r' && source[pos] !== '\n')) {
      line++;
      start = pos;
    }
    return ch;
  }
  function digits(n: number) {
    let value = 0;
    while (n--) {
      const digit = source[pos];
      if (!digit || !/[0-9a-fA-F]/.test(digit)) fail(location(), 'expected a hex digit');
      value = 16 * value + parseInt(take(), 16);
    }
    return value;
  }
  function comment(block: boolean) {
    const at = location();
    pos += 2;
    let directions = 0;
    while (pos < source.length && (block ? !source.startsWith('*/', pos) : !/[\n\r]/.test(source[pos]))) {
      const ch = take();
      if (/[\u202a\u202b\u202d\u202e]/.test(ch)) directions++;
      if (ch === '\u202c' && --directions < 0) fail(at, 'unmatched Unicode direction override in comment');
    }
    if (directions) fail(at, 'unclosed Unicode direction override in comment');
    if (block) {
      if (pos === source.length) fail(at, 'unterminated comment');
      pos += 2;
    }
  }
  function string(hex: boolean, at: string) {
    const quote = take(), bytes: number[] = [];
    while (source[pos] !== quote) {
      if (pos === source.length || /[\r\n]/.test(source[pos])) fail(at, 'unterminated string');
      if (hex) {
        if (bytes.length && source[pos] === '_') take();
        bytes.push(digits(2));
      } else if (source[pos] === '\\') {
        take();
        const escape = take();
        if (escape === 'x') bytes.push(digits(2));
        else if (escape === 'u') {
          const cp = digits(4);
          if (cp >= 0xd800 && cp <= 0xdfff) fail(at, 'invalid Unicode scalar');
          bytes.push(...new TextEncoder().encode(String.fromCodePoint(cp)));
        } else if (escape !== '\n') bytes.push(escapes.get(escape) ?? fail(at, 'invalid string escape'));
      } else {
        const ch = take().charCodeAt(0);
        if (ch < 32 || ch > 126) fail(at, 'use an escape for non-printable or non-ASCII bytes');
        bytes.push(ch);
      }
      if (bytes.length > IMAGE_LIMIT) fail(at, 'string exceeds image limit');
    }
    take();
    return Uint8Array.from(bytes);
  }
  return (): Token => {
    while (pos < source.length) {
      if (/\s/.test(source[pos])) take();
      else if (source.startsWith('//', pos)) comment(false);
      else if (source.startsWith('/*', pos)) comment(true);
      else break;
    }
    const begin = pos, at = location();
    if (pos === source.length) return { text: '', at };
    const hex = source.startsWith('hex"', pos) || source.startsWith("hex'", pos);
    if (hex || /['"]/.test(source[pos])) {
      if (hex) pos += 3;
      const bytes = string(hex, at);
      return { at, bytes, text: source.slice(begin, pos) };
    }
    if (source.startsWith(':=', pos) || source.startsWith('->', pos)) pos += 2;
    else if (/[\w$]/.test(take())) while (pos < source.length && /[\w$.]/.test(source[pos])) pos++;
    return { text: source.slice(begin, pos), at };
  };
}

export function stringName(t: Token, allowHex = false): string {
  if (!t.bytes || (!allowHex && t.text.startsWith('hex'))) fail(t.at, 'expected a quoted name');
  try {
    const name = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(t.bytes);
    return name || fail(t.at, 'empty object or data name');
  } catch {
    fail(t.at, 'expected a nonempty UTF-8 name');
  }
}

export function literal(t: Token): bigint {
  if (t.bytes) {
    if (t.bytes.length > 32) fail(t.at, 'string exceeds 32 bytes');
    let n = 0n;
    for (const byte of t.bytes) n = n * 256n + BigInt(byte);
    return n << BigInt((32 - t.bytes.length) * 8);
  }
  if (t.text === 'true') return 1n;
  if (t.text === 'false') return 0n;
  if (!/^(0x[0-9a-fA-F]+|0|[1-9][0-9]*)$/.test(t.text)) fail(t.at, 'expected a word literal');
  const hex = t.text.startsWith('0x');
  const digits = hex ? t.text.slice(2).replace(/^0+/, '') || '0' : t.text;
  // 2^256 - 1 has 64 hex digits and 78 decimal digits.
  if (digits.length > (hex ? 64 : 78)) fail(t.at, 'number exceeds 256 bits');
  const n = BigInt(hex ? '0x' + digits : digits);
  if (n >= (1n << 256n)) fail(t.at, 'number exceeds 256 bits');
  return n;
}

export function parse(source: string): YulObject {
  const next = lexer(source);
  let t = next(), depth = 0;
  function advance() {
    const old = t;
    t = next();
    return old;
  }
  function accept(text: string) {
    if (t.text !== text) return false;
    advance();
    return true;
  }
  function need(text: string) {
    if (!accept(text)) fail(t.at, 'expected ' + text + ', got ' + (t.text || 'end of input'));
  }
  function nested<T>(f: () => T): T {
    // Bound recursion across objects, blocks and calls before descent.
    if (++depth > NESTING_LIMIT) fail(t.at, 'Yul nesting exceeds ' + NESTING_LIMIT + ' levels');
    const result = f();
    depth--;
    return result;
  }
  function name() {
    if (!/^[a-zA-Z_$][\w$.]*$/.test(t.text) || reserved.has(t.text))
      fail(t.at, 'expected an identifier, got ' + (t.text || 'end of input'));
    if (t.text.endsWith('.') || t.text.includes('..')) fail(t.at, 'invalid dotted identifier ' + t.text);
    return advance();
  }
  function list<T>(read: () => T): T[] {
    const items: T[] = [];
    do {
      if (items.length === STACK_LIMIT) fail(t.at, 'more items than EVM stack slots');
      items.push(read());
    } while (accept(','));
    return items;
  }
  function expression(): Expr {
    if (t.bytes || /^[0-9]/.test(t.text) || t.text === 'true' || t.text === 'false')
      return { kind: 'literal', token: advance() };
    const token = name();
    if (!accept('(')) return { kind: 'read', token };
    if (accept(')')) return { kind: 'call', token, args: [] };
    const args = nested(() => list(expression));
    need(')');
    return { kind: 'call', token, args };
  }
  function statement(): Statement {
    const token = t;
    if (t.text === '{') return { kind: 'block', token, body: block() };
    if (accept('function')) {
      const fn = name();
      need('(');
      const args = t.text === ')' ? [] : list(name);
      need(')');
      const results = accept('->') ? list(name) : [];
      return { kind: 'function', token: fn, args, results, body: block() };
    }
    if (accept('let')) {
      const targets = list(name);
      return { kind: 'let', token, targets, value: accept(':=') ? expression() : undefined };
    }
    if (accept('if')) return { kind: 'if', token, condition: expression(), body: block() };
    if (accept('for')) return { kind: 'for', token, init: block(), condition: expression(), post: block(), body: block() };
    if (accept('switch')) {
      const value = expression(), cases = [];
      while (accept('case')) cases.push({ key: advance(), body: block() });
      const otherwise = accept('default') ? block() : undefined;
      if (!cases.length && !otherwise) fail(t.at, 'switch needs a case or default');
      return { kind: 'switch', token, value, cases, otherwise };
    }
    for (const kind of ['break', 'continue', 'leave'] as const) if (accept(kind)) return { kind, token };
    const value = expression();
    if (value.kind !== 'read') return { kind: 'expr', token, value };
    const targets = [token];
    while (accept(',')) {
      if (targets.length === STACK_LIMIT) fail(t.at, 'more items than EVM stack slots');
      targets.push(name());
    }
    need(':=');
    return { kind: 'assign', token, targets, value: expression() };
  }
  function block(): Block {
    need('{');
    return nested(() => {
      const body = [];
      while (!accept('}')) body.push(statement());
      return body;
    });
  }
  function object(): YulObject {
    need('object');
    const at = t.at, name = stringName(advance());
    need('{');
    need('code');
    const code = block(), parts = [];
    while (!accept('}')) {
      if (accept('data')) {
        const at = t.at, name = stringName(advance());
        const bytes = t.bytes ?? fail(t.at, 'expected data string');
        advance();
        parts.push({ name, at, bytes });
      } else parts.push(nested(object));
    }
    return { at, name, code, parts };
  }
  const root = t.text === '{' ? { name: '', at: t.at, code: block(), parts: [] } : object();
  if (t.text) fail(t.at, 'unexpected ' + t.text + ' after object');
  return root;
}
