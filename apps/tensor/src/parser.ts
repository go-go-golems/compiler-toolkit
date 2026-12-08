// parser.ts — Tix's source language, parsed straight into the Tix IR with the IR's builder. Every error is
// `line:col message`, the workbench's messages. Each value built gets its source position with `b.loc(…)`, so a
// value's trace (and a CUDA kernel's statements) leads back to the source line.
//
//   program   := fn+
//   fn        := 'fn' name '(' param (',' param)* ')' ':' type '{' statement* 'return' name ';' '}'
//   param     := name ':' type                     type := 'f32' '[' affine (',' affine)* ']'
//   statement := name '[' binders ']' (':' type)? '=' expr ';'
//   expr      := the usual + - * / with precedence; unary -; ( expr ); a number; a shape symbol;
//                name '[' affine, ... ']' (a read); exp|log|sqrt|tanh '(' expr ')'; max|min '(' expr ',' expr ')';
//                sum '(' binders ')' expr; max '(' binders ')' expr (a reduction, told from the binary max by lookahead)
//
// The parser is the workbench's (src/tensor/parser.ts), with the JSON tree it built replaced by builder calls.
import type { BuilderOfIR } from '@go-go-golems/compiler-toolkit';
import { add, constant, plain, provenNonNegative, signedText, variable, type Affine } from './affine.ts';
import { Tix, type Axis, type Tensor, type TixModule, type TixValue } from './ir.ts';

interface Token {
  text: string;
  line: number;
  col: number;
}
export class TixSyntaxError extends Error {
  declare line: number;
  declare col: number;
  constructor(t: Token, message: string) {
    super(`${t.line}:${t.col} ${message}`);
    this.line = t.line;
    this.col = t.col;
  }
}
function fail(t: Token, message: string): never {
  throw new TixSyntaxError(t, message);
}
const number = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const name = /^[A-Za-z_]\w*$/;
function lex(source: string): Token[] {
  const tokens: Token[] = [];
  const parts = /\/\/[^\r\n]*|\r\n|[\r\n]|[^\S\r\n]+|[A-Za-z_]\w*|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|./gy;
  let line = 1,
    col = 1;
  for (const [text] of source.matchAll(parts)) {
    if (text === '\n' || text === '\r' || text === '\r\n') {
      line++;
      col = 1;
      continue;
    }
    if (!/^\s|^\/\//.test(text)) tokens.push({ text, line, col });
    col += text.length;
  }
  return [...tokens, { text: '<end>', line, col }];
}
interface Binder {
  id: string;
  token: Token;
  dim?: Affine;
}
interface Access {
  index: Affine;
  extent: Affine;
  token: Token;
  binders: Map<string, Binder>;
}
function checkBounds({ index, extent, token, binders }: Access) {
  if ([...binders.values()].some(b => b.dim && !b.dim.terms.length && b.dim.constant === 0)) return;
  let lo = constant(index.constant),
    hi = constant(index.constant),
    excess: Affine;
  try {
    for (const [id, k] of index.terms) {
      const last = add(binders.get(id)!.dim!, constant(-1));
      if (k < 0) lo = add(lo, last, k);
      else hi = add(hi, last, k);
    }
    excess = add(hi, extent, -1);
  } catch (error) {
    fail(token, (error as Error).message);
  }
  if ((!lo.terms.length && lo.constant < 0) || (!excess.terms.length && excess.constant >= 0))
    fail(token, 'Index outside axis');
  // A bound that depends on the shape symbols must hold for every value they can take when the read runs: each symbol
  // is the length of an input axis (>= 0), and the read runs only when every loop around it does (each binder's
  // extent >= 1). What cannot be proven is refused; nothing checks it at run time.
  if (!lo.terms.length && !excess.terms.length) return;
  const loops = [...binders.values()].map(b => add(b.dim!, constant(-1)));
  const symbols = new Set([lo, excess, ...loops].flatMap(f => f.terms.map(([n]) => n)));
  const facts = [...loops, ...[...symbols].map(variable)];
  if (!provenNonNegative(lo, facts)) fail(token, `Index not proven inside axis: lowest ${signedText(lo)}`);
  if (!provenNonNegative(add(constant(-1), excess, -1), facts))
    fail(token, `Index not proven inside axis: highest ${signedText(hi)}, axis ${signedText(extent)}`);
}

/** Parse Tix source into a new Tix module. `file` prefixes the source positions values record. */
export function parse(source: string, file = 'tix'): TixModule {
  return new Parser(lex(source), source.split(/\r\n|\r|\n/), file).program();
}

type B = BuilderOfIR<typeof Tix>;

class Parser {
  declare tokens: Token[];
  declare lines: string[];
  declare file: string;
  pos = 0;
  nextId = 0;
  /** the tensors in scope: each with its shape and the value a read takes as its argument */
  tensors = new Map<string, Tensor & { value?: TixValue }>();
  symbols = new Set<string>();
  scope = new Map<string, Binder>();
  accesses: Access[] = [];
  b: B | null = null;
  mod = Tix.module();
  constructor(tokens: Token[], lines: string[], file: string) {
    this.tokens = tokens;
    this.lines = lines;
    this.file = file;
  }
  get t() {
    return this.tokens[this.pos];
  }
  take(s: string) {
    if (this.t.text !== s) return false;
    this.pos++;
    return true;
  }
  expect(s: string) {
    if (!this.take(s)) fail(this.t, `Expected ${s}`);
  }
  ident() {
    const t = this.t;
    if (!name.test(t.text)) fail(t, 'Expected name');
    this.pos++;
    return t;
  }
  list<T>(read: () => T): T[] {
    const out = [read()];
    while (this.take(',')) out.push(read());
    return out;
  }
  /** the builder, placed at `t`'s source position */
  at(t: Token): B {
    return this.b!.loc(`${this.file}:${t.line}:${t.col}`, this.lines[t.line - 1].trim());
  }
  program(): TixModule {
    do this.fn();
    while (this.t.text !== '<end>');
    return this.mod;
  }
  affine(index: boolean, min = 0): Affine {
    const start = this.t;
    let a: Affine;
    if (this.take('-')) a = add(constant(0), this.affine(index, 3), -1);
    else if (this.take('(')) {
      a = this.affine(index);
      this.expect(')');
    } else if (/^\d+$/.test(start.text)) {
      this.pos++;
      a = constant(Number(start.text));
      if (!Number.isSafeInteger(a.constant)) fail(start, 'Invalid integer');
    } else {
      const n = this.ident();
      const binder = this.scope.get(n.text);
      if (index && !binder) fail(n, 'Unknown index');
      a = variable(index ? binder!.id : n.text);
    }
    while (true) {
      const op = this.t,
        prec = op.text === '*' ? 2 : ['+', '-'].includes(op.text) ? 1 : 0;
      if (prec <= min) break;
      this.pos++;
      const b = this.affine(index, prec);
      try {
        if (op.text === '*') {
          if (a.terms.length && b.terms.length) fail(op, 'Non-affine product');
          a = a.terms.length ? add(constant(0), a, b.constant) : add(constant(0), b, a.constant);
        } else a = add(a, b, op.text === '+' ? 1 : -1);
      } catch (error) {
        if (error instanceof TixSyntaxError) throw error;
        fail(op, (error as Error).message);
      }
    }
    return a;
  }
  type(input = false) {
    this.expect('f32');
    this.expect('[');
    const dims = this.list(() => {
      const t = this.t,
        d = this.affine(false);
      if (!d.terms.length && d.constant < 0) fail(t, 'Negative dimension');
      if (!input) for (const [n] of d.terms) if (!this.symbols.has(n)) fail(t, 'Unbound shape ' + n);
      return d;
    });
    this.expect(']');
    return dims;
  }
  fn() {
    this.tensors.clear();
    this.symbols.clear();
    this.nextId = 0;
    const start = this.t;
    this.expect('fn');
    const fnName = this.ident();
    this.expect('(');
    const positions: Token[] = [];
    const params = this.list(() => {
      const n = this.ident();
      positions.push(n);
      if (this.tensors.has(n.text)) fail(n, 'Duplicate parameter');
      this.expect(':');
      const p = { name: n.text, shape: this.type(true) };
      this.tensors.set(p.name, p);
      return p;
    });
    for (const p of params)
      for (const d of p.shape) {
        const n = plain(d);
        if (n) this.symbols.add(n);
      }
    params.forEach((p, i) => {
      for (const d of p.shape)
        for (const [n] of d.terms) if (!this.symbols.has(n)) fail(positions[i], 'No input axis binds ' + n);
    });
    this.expect(')');
    this.expect(':');
    const shape = this.type();
    this.expect('{');
    if (this.mod.fns.some(f => f.name === fnName.text)) fail(start, 'Duplicate function');
    const f = this.mod.fn(
      fnName.text,
      params.map(p => p.name),
      (b, ...values) => {
        this.b = b;
        params.forEach((p, i) => (this.tensors.get(p.name)!.value = values[i]));
        while (!this.take('return')) this.statement();
        const result = this.ident(),
          tensor = this.tensors.get(result.text);
        if (!tensor || JSON.stringify(tensor.shape) !== JSON.stringify(shape))
          fail(result, 'Invalid return tensor or shape');
        this.expect(';');
        this.expect('}');
        this.at(result).ret(tensor.value!);
      },
    );
    f.meta.params = params.map(p => ({ name: p.name, shape: p.shape }));
    f.meta.result = this.tokens[this.pos - 3].text;
    f.meta.shape = shape;
  }
  binders() {
    const seen = new Set<string>();
    return this.list(() => {
      const token = this.ident();
      if (seen.has(token.text)) fail(token, 'Duplicate binder');
      seen.add(token.text);
      const b: Binder = { token, id: 'i' + this.nextId++ };
      this.scope.set(token.text, b);
      return b;
    });
  }
  axes(binders: Binder[]): Axis[] {
    return binders.map(b => ({
      id: b.id,
      extent: { kind: 'dim', dim: b.dim ?? fail(b.token, 'Cannot infer extent') },
    }));
  }
  statement() {
    this.scope.clear();
    this.accesses = [];
    const t = this.ident();
    if (this.tensors.has(t.text)) fail(t, 'Tensor already assigned');
    this.expect('[');
    const binders = this.binders();
    this.expect(']');
    if (this.take(':')) {
      const dims = this.type();
      if (dims.length !== binders.length) fail(t, 'Declared rank mismatch');
      binders.forEach((b, i) => (b.dim = dims[i]));
    }
    this.expect('=');
    const expr = this.expr();
    this.expect(';');
    const axes = this.axes(binders),
      shape = binders.map(b => b.dim!);
    this.accesses.forEach(checkBounds);
    const value = this.at(t).define(expr, { tensor: t.text, axes, shape }).named(t.text);
    this.tensors.set(t.text, { name: t.text, shape, value });
  }
  expr(min = 0): TixValue {
    let e = this.primary();
    while (true) {
      const op = this.t,
        prec = ['+', '-'].includes(op.text) ? 1 : ['*', '/'].includes(op.text) ? 2 : 0;
      if (prec <= min) return e;
      this.pos++;
      const rhs = this.expr(prec);
      const b = this.at(op);
      e = op.text === '+' ? b.add(e, rhs) : op.text === '-' ? b.sub(e, rhs) : op.text === '*' ? b.mul(e, rhs) : b.div(e, rhs);
    }
  }
  maxBinderList() {
    let i = this.pos;
    const names: string[] = [];
    while (name.test(this.tokens[i].text)) {
      names.push(this.tokens[i++].text);
      if (this.tokens[i].text !== ',') break;
      i++;
    }
    if (this.tokens[i].text !== ')') return false;
    const next = this.tokens[i + 1]?.text ?? '';
    return (
      (next === '(' || next === '-' || name.test(next) || number.test(next)) &&
      !(next === '-' && names.length === 2 && names.every(n => this.symbols.has(n)))
    );
  }
  primary(): TixValue {
    const t = this.t;
    if (this.take('-')) {
      const x = this.expr(2);
      return this.at(t).neg(x);
    }
    if (this.take('(')) {
      const e = this.expr();
      this.expect(')');
      return e;
    }
    if (number.test(t.text)) {
      this.pos++;
      return this.at(t).lit(t.text);
    }
    const n = this.ident().text;
    if (this.take('[')) {
      const tensor = this.tensors.get(n);
      if (!tensor) fail(t, 'Unknown tensor ' + n);
      let axis = 0;
      const indices = this.list(() => {
        const start = this.pos,
          tok = this.t,
          a = this.affine(true);
        const d = tensor.shape[axis++];
        if (!d) fail(tok, 'Too many axes');
        if (this.pos === start + 1 && name.test(tok.text)) {
          const b = this.scope.get(tok.text)!;
          if (b.dim && JSON.stringify(b.dim) !== JSON.stringify(d)) fail(tok, 'Inconsistent extent');
          b.dim = d;
        }
        const binders = new Map([...this.scope.values()].map(b => [b.id, b]));
        this.accesses.push({ index: a, extent: d, token: tok, binders });
        return a;
      });
      this.expect(']');
      if (indices.length !== tensor.shape.length) fail(t, 'Wrong reference rank');
      return this.at(t).load(tensor.value!, { indices });
    }
    if (this.take('(')) {
      if (n === 'sum' || (n === 'max' && this.maxBinderList())) {
        const outer = this.scope;
        this.scope = new Map(outer);
        const binders = this.binders();
        this.expect(')');
        const body = this.expr(),
          axes = this.axes(binders);
        this.scope = outer;
        return n === 'sum' ? this.at(t)['reduce.sum'](body, { axes }) : this.at(t)['reduce.max'](body, { axes });
      }
      const args = this.list(() => this.expr());
      this.expect(')');
      const arity = ['exp', 'log', 'sqrt', 'tanh'].includes(n) ? 1 : ['max', 'min'].includes(n) ? 2 : 0;
      if (!arity || args.length !== arity) fail(t, 'Invalid intrinsic call');
      const b = this.at(t);
      switch (n) {
        case 'exp':
          return b.exp(args[0]);
        case 'log':
          return b.log(args[0]);
        case 'sqrt':
          return b.sqrt(args[0]);
        case 'tanh':
          return b.tanh(args[0]);
        case 'max':
          return b.max(args[0], args[1]);
        default:
          return b.min(args[0], args[1]);
      }
    }
    if (!this.symbols.has(n)) fail(t, 'Unknown shape ' + n);
    return this.at(t).dim(n);
  }
}
