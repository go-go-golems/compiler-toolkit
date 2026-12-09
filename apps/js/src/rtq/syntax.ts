// syntax.ts — rtq's lexer and parser (the rtq document §8, "The grammar"): recursive descent for declarations and
// statements, Pratt parsing for expressions. `parse(file, source)` gives the syntax tree of ast.ts or throws an RtqError
// at the first token it cannot use, naming what it expected.
//
// One ambiguity needs lookahead: `Cast<HeapNumber>(o)` against `a < b`. A name followed by `<` starts type arguments
// when the tokens up to the matching `>` could all be a type list (names, `,`, `|`, `<`, `>`) and a `(` follows.

import { RtqError } from './ast.ts';
import type { BinaryOp, BlockStmt, Case, Decl, Expr, LabelDecl, Otherwise, Param, Pos, Signature, SourceFile, Stmt, TryLabel, TryStmt, TypeExpr, TypeParam, TypeRef } from './ast.ts';

interface Token {
  kind: 'name' | 'number' | 'string' | 'punct' | 'eof';
  text: string;
  pos: Pos;
}

const PUNCT = ['@', '>>>', '<<', '>>', '<=', '>=', '==', '!=', '&&', '||', '(', ')', '{', '}', '[', ']', ';', ':', ',', '.', '|', '&', '^', '<', '>', '=', '+', '-', '*', '/', '%', '!', '~'];

function lex(file: string, source: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  let line = 1;
  let lineStart = 0;
  const pos = (start: number, end: number): Pos => ({ file, line, col: start - lineStart + 1, start, end });
  while (i < source.length) {
    const c = source[i];
    if (c === '\n') {
      i++;
      line++;
      lineStart = i;
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r') {
      i++;
      continue;
    }
    if (source.startsWith('//', i)) {
      while (i < source.length && source[i] !== '\n') i++;
      continue;
    }
    if (source.startsWith('/*', i)) {
      const end = source.indexOf('*/', i + 2);
      if (end < 0) throw new RtqError(pos(i, i + 2), 'a comment that never ends');
      for (let k = i; k < end; k++)
        if (source[k] === '\n') {
          line++;
          lineStart = k + 1;
        }
      i = end + 2;
      continue;
    }
    const start = i;
    if (/[A-Za-z_$]/.test(c)) {
      while (i < source.length && /[A-Za-z0-9_$]/.test(source[i])) i++;
      out.push({ kind: 'name', text: source.slice(start, i), pos: pos(start, i) });
      continue;
    }
    if (/[0-9]/.test(c)) {
      if (source.startsWith('0x', i) || source.startsWith('0X', i)) {
        i += 2;
        while (i < source.length && /[0-9a-fA-F_]/.test(source[i])) i++;
      } else {
        while (i < source.length && /[0-9_]/.test(source[i])) i++;
        if (source[i] === '.' && /[0-9]/.test(source[i + 1] ?? '')) {
          i++;
          while (i < source.length && /[0-9_]/.test(source[i])) i++;
        }
        if (source[i] === 'e' || source[i] === 'E') {
          i++;
          if (source[i] === '+' || source[i] === '-') i++;
          while (i < source.length && /[0-9]/.test(source[i])) i++;
        }
      }
      out.push({ kind: 'number', text: source.slice(start, i), pos: pos(start, i) });
      continue;
    }
    if (c === '"') {
      // a string constant: JSON's escapes
      i++;
      while (i < source.length && source[i] !== '"') {
        if (source[i] === '\\') i++;
        if (source[i] === '\n') throw new RtqError(pos(start, i), 'a string constant that never ends');
        i++;
      }
      if (i >= source.length) throw new RtqError(pos(start, i), 'a string constant that never ends');
      i++;
      out.push({ kind: 'string', text: JSON.parse(source.slice(start, i)) as string, pos: pos(start, i) });
      continue;
    }
    // `…` stands for code a document leaves out; a parser of real sources does not accept it
    const p = PUNCT.find(q => source.startsWith(q, i));
    if (!p) throw new RtqError(pos(i, i + 1), `unexpected character ${JSON.stringify(c)}`);
    i += p.length;
    out.push({ kind: 'punct', text: p, pos: pos(start, i) });
  }
  out.push({ kind: 'eof', text: 'the end of the file', pos: pos(i, i) });
  return out;
}

/** binding powers of the binary operators: higher binds tighter */
const BINARY: Readonly<Record<BinaryOp, number>> = {
  '||': 1,
  '&&': 2,
  '|': 3,
  '^': 4,
  '&': 5,
  '==': 6,
  '!=': 6,
  '<': 7,
  '<=': 7,
  '>': 7,
  '>=': 7,
  '<<': 8,
  '>>': 8,
  '>>>': 8,
  '+': 9,
  '-': 9,
  '*': 10,
  '/': 10,
  '%': 10,
};
const UNARY_POWER = 11;

class Parser {
  declare toks: Token[];
  declare k: number;
  declare file: string;
  constructor(file: string, source: string) {
    this.file = file;
    this.toks = lex(file, source);
    this.k = 0;
  }

  // ---------------------------------------------------------------- tokens
  get tok(): Token {
    return this.toks[this.k];
  }
  peek(n = 1): Token {
    return this.toks[Math.min(this.k + n, this.toks.length - 1)];
  }
  is(text: string): boolean {
    const t = this.tok;
    return (t.kind === 'punct' || t.kind === 'name') && t.text === text;
  }
  eat(text: string): boolean {
    if (!this.is(text)) return false;
    this.k++;
    return true;
  }
  fail(expected: string): never {
    const t = this.tok;
    throw new RtqError(t.pos, `expected ${expected}, found ${t.kind === 'eof' ? t.text : `'${t.text}'`}`);
  }
  expect(text: string, what = `'${text}'`): Token {
    if (!this.is(text)) this.fail(what);
    return this.toks[this.k++];
  }
  name(what = 'a name'): string {
    if (this.tok.kind !== 'name') this.fail(what);
    return this.toks[this.k++].text;
  }
  /** a node's position: from its first token to the last one taken */
  span(start: Pos): Pos {
    const last = this.toks[Math.max(this.k - 1, 0)];
    return { ...start, end: Math.max(last.pos.end, start.start) };
  }

  // ---------------------------------------------------------------- types
  typeRef(): TypeRef {
    const pos = this.tok.pos;
    const name = this.name('a type');
    const args: TypeExpr[] = [];
    if (this.eat('<')) {
      do args.push(this.type());
      while (this.eat(','));
      this.expect('>');
    }
    return { kind: 'ref', pos: this.span(pos), name, args };
  }
  type(): TypeExpr {
    const pos = this.tok.pos;
    const first = this.typeRef();
    if (!this.is('|')) return first;
    const members = [first];
    while (this.eat('|')) members.push(this.typeRef());
    return { kind: 'union', pos: this.span(pos), members };
  }

  // ---------------------------------------------------------------- declarations
  file_(source: string): SourceFile {
    const decls: Decl[] = [];
    while (this.tok.kind !== 'eof') decls.push(this.decl());
    return { file: this.file, source, decls };
  }
  decl(): Decl {
    const pos = this.tok.pos;
    if (this.eat('type')) {
      const name = this.name();
      this.expect('=');
      const type = this.type();
      this.expect(';');
      return { kind: 'type', pos: this.span(pos), name, type };
    }
    const abstract = this.is('@') && this.peek().text === 'abstract';
    if (abstract) this.k += 2;
    if (abstract && !this.is('class')) this.fail("'class' after @abstract");
    if (this.is('class') || (this.is('transient') && this.peek().text === 'class')) {
      const transient = this.eat('transient');
      this.expect('class');
      const name = this.name('a class name');
      const ext = this.eat('extends') ? this.name('the class it extends') : null;
      this.expect('{');
      const fields = [];
      while (!this.eat('}')) {
        const fpos = this.tok.pos;
        const fname = this.name('a field, or }');
        let index: string | null = null;
        if (this.eat('[')) {
          index = this.name('the field holding the length');
          this.expect(']');
        }
        this.expect(':');
        const type = this.type();
        this.expect(';');
        fields.push({ pos: this.span(fpos), name: fname, index, type });
      }
      return { kind: 'class', pos: this.span(pos), name, transient, abstract, extends: ext, fields };
    }
    if (this.eat('extern')) {
      const transitioning = this.eat('transitioning');
      const what = this.eat('macro') ? 'macro' : this.eat('runtime') ? 'runtime' : this.fail("'macro' or 'runtime'");
      const name = this.name();
      const sig = this.signature(true);
      this.expect(';');
      return { kind: 'extern', pos: this.span(pos), what, name, transitioning, sig };
    }
    const transitioning = this.eat('transitioning');
    const kind = this.eat('macro') ? 'macro' : this.eat('builtin') ? 'builtin' : this.fail("a declaration: 'type', 'class', 'macro', 'builtin' or 'extern'");
    const name = this.name();
    const typeParams: TypeParam[] = [];
    if (this.eat('<')) {
      do {
        const tpos = this.tok.pos;
        const tname = this.name('a type parameter');
        this.expect(':');
        this.expect('type');
        typeParams.push({ pos: this.span(tpos), name: tname });
      } while (this.eat(','));
      this.expect('>');
    }
    const sig = this.signature(false);
    const body = this.eat(';') ? null : this.block();
    return { kind, pos: this.span(pos), name, transitioning, typeParams, sig, body };
  }
  /** `(implicit …)(…): T labels …`; an extern's parameters may be types alone */
  signature(types: boolean): Signature {
    let implicit: Param[] = [];
    if (this.is('(') && this.peek().text === 'implicit') {
      this.expect('(');
      this.expect('implicit');
      implicit = this.params(false, ')');
    }
    this.expect('(');
    const params = this.params(types, ')');
    this.expect(':', "':' and the result type");
    const result = this.type();
    const labels: LabelDecl[] = [];
    if (this.eat('labels'))
      do {
        const lpos = this.tok.pos;
        const name = this.name('a label');
        const ltypes: TypeExpr[] = [];
        if (this.eat('(') && !this.eat(')')) {
          do ltypes.push(this.type());
          while (this.eat(','));
          this.expect(')');
        }
        labels.push({ pos: this.span(lpos), name, types: ltypes });
      } while (this.eat(','));
    return { implicit, params, result, labels };
  }
  /** parameters up to and including `close` */
  params(typesAlone: boolean, close: string): Param[] {
    const out: Param[] = [];
    if (this.eat(close)) return out;
    do {
      const pos = this.tok.pos;
      if (typesAlone && !(this.tok.kind === 'name' && this.peek().text === ':')) {
        out.push({ pos, name: null, type: this.type() });
        continue;
      }
      const name = this.name('a parameter');
      this.expect(':', `':' and the type of ${name}`);
      out.push({ pos: this.span(pos), name, type: this.type() });
    } while (this.eat(','));
    this.expect(close);
    return out;
  }

  // ---------------------------------------------------------------- statements
  block(): BlockStmt {
    const pos = this.expect('{').pos;
    const stmts: Stmt[] = [];
    while (!this.eat('}')) stmts.push(this.stmt());
    return { kind: 'block', pos: this.span(pos), stmts };
  }
  stmt(): Stmt {
    const pos = this.tok.pos;
    if (this.is('{')) return this.block();
    if (this.is('let') || this.is('const')) {
      const mutable = this.tok.text === 'let';
      this.k++;
      const name = this.name();
      const type = this.eat(':') ? this.type() : null;
      this.expect('=');
      const init = this.expr();
      this.expect(';');
      return { kind: 'let', pos: this.span(pos), mutable, name, type, init };
    }
    if (this.eat('if')) {
      this.expect('(');
      const cond = this.expr();
      this.expect(')');
      const deferred = this.eat('deferred');
      const then = this.stmt();
      const els = this.eat('else') ? this.stmt() : null;
      return { kind: 'if', pos: this.span(pos), cond, deferred, then, else: els };
    }
    if (this.eat('while')) {
      this.expect('(');
      const cond = this.expr();
      this.expect(')');
      return { kind: 'while', pos: this.span(pos), cond, body: this.stmt() };
    }
    if (this.eat('return')) {
      const value = this.is(';') ? null : this.expr();
      this.expect(';');
      return { kind: 'return', pos: this.span(pos), value };
    }
    if (this.eat('goto')) {
      const label = this.name('a label');
      const args = this.eat('(') ? this.args() : [];
      this.expect(';');
      return { kind: 'goto', pos: this.span(pos), label, args };
    }
    if (this.eat('try')) {
      const body = this.block();
      const labels: TryLabel[] = [];
      while (this.is('label')) {
        const lpos = this.tok.pos;
        this.k++;
        const name = this.name('a label');
        const params = this.eat('(') ? this.params(false, ')') : [];
        const deferred = this.eat('deferred');
        labels.push({ pos: this.span(lpos), name, params, deferred, body: this.block() });
      }
      let handler: TryStmt['catch'] = null;
      if (this.is('catch')) {
        const cpos = this.tok.pos;
        this.k++;
        this.expect('(');
        const name = this.name('the name of the caught value');
        this.expect(':', "':' and the type of the caught value");
        const type = this.type();
        this.expect(')');
        handler = { pos: this.span(cpos), name, type, body: this.block() };
      }
      if (!labels.length && !handler) this.fail("'label' or 'catch' after the try block");
      return { kind: 'try', pos: this.span(pos), body, labels, catch: handler };
    }
    if (this.eat('typeswitch')) {
      this.expect('(');
      const subject = this.expr();
      this.expect(')');
      this.expect('{');
      const cases: Case[] = [];
      while (!this.eat('}')) {
        const cpos = this.expect('case', "'case' or '}'").pos;
        this.expect('(');
        const name = this.tok.kind === 'name' && this.peek().text === ':' ? this.name() : null;
        if (name !== null) this.expect(':');
        const type = this.type();
        this.expect(')');
        this.expect(':');
        cases.push({ pos: this.span(cpos), name, type, body: this.stmt() });
      }
      return { kind: 'typeswitch', pos: this.span(pos), subject, cases };
    }
    if (this.is('break') || this.is('continue')) {
      const kind = this.tok.text as 'break' | 'continue';
      this.k++;
      this.expect(';');
      return { kind, pos: this.span(pos) };
    }
    const expr = this.expr();
    if (this.eat('=')) {
      if (expr.kind !== 'name' && expr.kind !== 'field' && expr.kind !== 'index') throw new RtqError(expr.pos, 'only a variable, a field or an element can be assigned');
      const value = this.expr();
      this.expect(';');
      return { kind: 'assign', pos: this.span(pos), target: expr, value };
    }
    this.expect(';', "';' after the expression");
    return { kind: 'expr', pos: this.span(pos), expr };
  }

  // ---------------------------------------------------------------- expressions
  expr(min = 0): Expr {
    let left = this.unary();
    for (;;) {
      const t = this.tok;
      const power = t.kind === 'punct' ? BINARY[t.text as BinaryOp] : undefined;
      if (power === undefined || power <= min) return left;
      this.k++;
      const right = this.expr(power);
      left = { kind: 'binary', pos: { ...left.pos, end: right.pos.end }, op: t.text as BinaryOp, left, right };
    }
  }
  unary(): Expr {
    const pos = this.tok.pos;
    if (this.is('!') || this.is('-') || this.is('~')) {
      const op = this.tok.text as '!' | '-' | '~';
      this.k++;
      const operand = this.expr(UNARY_POWER);
      return { kind: 'unary', pos: this.span(pos), op, operand };
    }
    let e = this.primary();
    for (;;) {
      if (this.eat('.')) {
        const name = this.name('a field');
        e = { kind: 'field', pos: this.span(pos), object: e, name };
      } else if (e.kind === 'field' && this.eat('[')) {
        const index = this.expr();
        this.expect(']');
        e = { kind: 'index', pos: this.span(pos), field: e, index };
      } else return e;
    }
  }
  primary(): Expr {
    const t = this.tok;
    const pos = t.pos;
    if (t.kind === 'number') {
      this.k++;
      return { kind: 'number', pos, text: t.text.replace(/_/g, ''), float: !/^0[xX]/.test(t.text) && /[.eE]/.test(t.text) };
    }
    if (t.kind === 'string') {
      this.k++;
      return { kind: 'string', pos, value: t.text };
    }
    if (this.eat('(')) {
      const e = this.expr();
      this.expect(')');
      return e;
    }
    if (t.kind !== 'name') this.fail('an expression');
    if (t.text === 'new' && this.peek().kind === 'name' && this.peek(2).text === '{') {
      this.k++;
      const cls = this.name('a class');
      this.expect('{');
      const inits: { pos: Pos; name: string; value: Expr }[] = [];
      while (!this.eat('}')) {
        const ipos = this.tok.pos;
        const name = this.name('a field, or }');
        this.expect(':');
        inits.push({ pos: this.span(ipos), name, value: this.expr() });
        if (!this.is('}')) this.expect(',', "',' or '}'");
      }
      return { kind: 'new', pos: this.span(pos), class: cls, inits };
    }
    if (t.text === 'true' || t.text === 'false') {
      this.k++;
      return { kind: 'bool', pos, value: t.text === 'true' };
    }
    this.k++;
    const typeArgs: TypeExpr[] = [];
    if (this.is('<') && this.typeArgsAhead()) {
      this.expect('<');
      do typeArgs.push(this.type());
      while (this.eat(','));
      this.expect('>');
    }
    if (!this.eat('(')) {
      if (typeArgs.length) this.fail("'(' after the type arguments");
      return { kind: 'name', pos, name: t.text };
    }
    const args = this.args();
    let otherwise: Otherwise | null = null;
    if (this.is('otherwise')) {
      const opos = this.tok.pos;
      this.k++;
      if (this.eat('goto')) {
        const label = this.name('a label');
        const gargs = this.eat('(') ? this.args() : [];
        otherwise = { kind: 'goto', pos: this.span(opos), label, args: gargs };
      } else if (this.eat('return')) {
        const value = this.is(';') || this.is(')') || this.is(',') ? null : this.expr();
        otherwise = { kind: 'return', pos: this.span(opos), value };
      } else otherwise = { kind: 'label', pos: this.span(opos), label: this.name("a label, 'goto' or 'return'") };
    }
    return { kind: 'call', pos: this.span(pos), callee: t.text, typeArgs, args, otherwise };
  }
  /** arguments after '(' up to and including ')' */
  args(): Expr[] {
    const out: Expr[] = [];
    if (this.eat(')')) return out;
    do out.push(this.expr());
    while (this.eat(','));
    this.expect(')', "',' or ')'");
    return out;
  }
  /** at '<': does a type list follow, closed by '>' and then '('? */
  typeArgsAhead(): boolean {
    let depth = 0;
    for (let n = 0; ; n++) {
      const t = this.peek(n);
      if (t.kind === 'name') continue;
      if (t.kind !== 'punct') return false;
      if (t.text === '<') depth++;
      else if (t.text === '>') {
        if (--depth === 0) return this.peek(n + 1).text === '(';
      } else if (t.text !== ',' && t.text !== '|') return false;
    }
  }
}

/** the syntax tree of one rtq source file */
export function parse(file: string, source: string): SourceFile {
  return new Parser(file, source).file_(source);
}
