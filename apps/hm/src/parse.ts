// Expression IDs are assigned in postorder. A lambda or let ID doubles as its binder ID.
export interface Span { readonly start: number; readonly end: number }
type Form =
  | { kind: 'literal'; value: boolean | number }
  | { kind: 'var'; name: string }
  | { kind: 'fun'; name: string; body: Expr }
  | { kind: 'let'; name: string; recursive: boolean; rhs: Expr; body: Expr }
  | { kind: 'if'; test: Expr; yes: Expr; no: Expr }
  | { kind: 'fst' | 'snd'; pair: Expr }
  | { kind: 'call' | '+' | '==' | 'pair'; left: Expr; right: Expr };
export type Expr = Readonly<Form & Span & { id: number }>;

export function error(at: Span, message: string): never {
  throw new Error(`[${at.start},${at.end}) ${message}`);
}

const reserved = new Set(['let','rec','in','fun','if','then','else','true','false','fst','snd']);
const identifier = (s: string) => /^[A-Za-z_]/.test(s) && !reserved.has(s);

export function parse(source: string): Expr {
  const tokens: (Span & { text: string })[] = [];
  for (const m of source.matchAll(/\s+|[A-Za-z_][A-Za-z_0-9']*|-?\d+|->|==|./gs)) {
    const text = m[0];
    if (/^\s/.test(text)) continue;
    tokens.push({ text, start: m.index!, end: m.index! + text.length });
  }
  tokens.push({ text: '', start: source.length, end: source.length });
  let pos = 0, next = 0;
  const token = () => tokens[pos];
  const peek = () => token().text;
  function accept(s: string) {
    if (peek() !== s) return false;
    pos++;
    return true;
  }
  function expect(s: string) {
    if (!accept(s)) error(token(), 'expected ' + s);
  }
  function name() {
    if (!identifier(peek())) error(token(), 'expected an identifier');
    return tokens[pos++].text;
  }
  function node(start: number, form: Form): Expr {
    return Object.freeze({ id: next++, start, end: tokens[pos-1].end, ...form });
  }
  function atom(): Expr {
    const { start, text } = token();
    if (accept('(')) {
      const left = expr();
      if (accept(',')) {
        const right = expr();
        expect(')');
        return node(start, { kind: 'pair', left, right });
      }
      expect(')');
      return Object.freeze({ ...left, start, end: tokens[pos-1].end });
    }
    if (accept('fst') || accept('snd')) return node(start, { kind: text as 'fst' | 'snd', pair: atom() });
    if (accept('true') || accept('false')) return node(start, { kind: 'literal', value: text === 'true' });
    if (/^-?\d/.test(text)) {
      const value = Number(text);
      if ((value | 0) !== value) error(token(), 'integer outside i32');
      pos++;
      return node(start, { kind: 'literal', value: value | 0 });
    }
    if (identifier(text)) return node(start, { kind: 'var', name: name() });
    error(token(), 'expected an expression');
  }
  function application(): Expr {
    let left = atom();
    while (identifier(peek()) || /^-?\d/.test(peek()) || ['(', 'true', 'false', 'fst', 'snd'].includes(peek()))
      left = node(left.start, { kind: 'call', left, right: atom() });
    return left;
  }
  function sum(): Expr {
    let left = application();
    while (accept('+')) left = node(left.start, { kind: '+', left, right: application() });
    return left;
  }
  function expr(): Expr {
    const { start } = token();
    if (accept('let')) {
      const recursive = accept('rec');
      const id = name();
      expect('=');
      const rhs = expr();
      if (recursive && rhs.kind !== 'fun') error(rhs, 'recursive definition requires a function');
      expect('in');
      return node(start, { kind: 'let', name: id, rhs, recursive, body: expr() });
    }
    if (accept('fun')) {
      const id = name();
      expect('->');
      return node(start, { kind: 'fun', name: id, body: expr() });
    }
    if (accept('if')) {
      const test = expr();
      expect('then');
      const yes = expr();
      expect('else');
      return node(start, { kind: 'if', test, yes, no: expr() });
    }
    const left = sum();
    return accept('==') ? node(start, { kind: '==', left, right: sum() }) : left;
  }
  const tree = expr();
  if (peek()) error(token(), 'unexpected token ' + peek());
  return tree;
}
