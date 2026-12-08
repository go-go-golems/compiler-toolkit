// parse.ts — the parser: preprocessed tokens to the AST (ast.ts). Recursive descent; binary expressions by precedence
// climbing. C's one context-sensitive point, whether an identifier names a type, is decided by a scope stack that
// records, for every ordinary identifier declared, whether it is a typedef (C11 6.2.1: the scope of an identifier
// starts right after its declarator). Errors carry the position of the offending token.

import { fail } from '../diag.ts';
import type { Pos } from '../diag.ts';
import type { Token } from './lex.ts';
import { charValue, decodeEscapes } from './pp.ts';
import { noQuals } from './ast.ts';
import type {
  Attr, BaseName, Decl, DeclPart, DeclSpec, Declarator, Designator, EnumItem, Expr, External, FuncDef, Init, InitDecl,
  MemberDecl, ParamDecl, Quals, Stmt, TypeName, TypeSpec,
} from './ast.ts';

const KEYWORDS = new Set([
  'auto', 'break', 'case', 'char', 'const', 'continue', 'default', 'do', 'double', 'else', 'enum', 'extern', 'float', 'for',
  'goto', 'if', 'inline', 'int', 'long', 'register', 'restrict', 'return', 'short', 'signed', 'sizeof', 'static', 'struct',
  'switch', 'typedef', 'union', 'unsigned', 'void', 'volatile', 'while', '_Alignas', '_Alignof', '_Atomic', '_Bool',
  '_Complex', '_Generic', '_Imaginary', '_Noreturn', '_Static_assert', '_Thread_local',
]);
/**
 * GNU spellings, mapped to the keyword they stand for. (C23's bool, alignof, alignas, static_assert, thread_local are
 * not keywords in C11, where a program may use them as names: the headers define them as macros.)
 */
const ALIASES: Record<string, string> = {
  __const: 'const', __const__: 'const', __volatile: 'volatile', __volatile__: 'volatile', __restrict: 'restrict',
  __restrict__: 'restrict', __inline: 'inline', __inline__: 'inline', __signed: 'signed', __signed__: 'signed',
  __alignof: '_Alignof', __alignof__: '_Alignof', __typeof: 'typeof', __typeof__: 'typeof', __complex__: '_Complex',
  __complex: '_Complex', __thread: '_Thread_local',
};
const TYPE_WORDS = new Set(['void', 'char', 'short', 'int', 'long', 'float', 'double', 'signed', 'unsigned', '_Bool', '_Complex']);
const QUAL_WORDS = new Set(['const', 'volatile', 'restrict', '_Atomic']);
const STORAGE_WORDS = new Set(['typedef', 'extern', 'static', 'auto', 'register', '_Thread_local']);

const posOf = (t: Token): Pos => ({ file: t.file, line: t.line, col: t.col });

export function parse(tokens: Token[]): External[] {
  return new Parser(tokens).unit();
}

/** parse a single expression (the tests and the CLI's --expr use it) */
export function parseExpr(tokens: Token[]): Expr {
  const p = new Parser(tokens);
  const e = p.expr();
  if (p.peek().kind !== 'eof') fail(p.at(), `unexpected '${p.peek().text}'`);
  return e;
}

class Parser {
  declare toks: Token[];
  declare i: number;
  /** ordinary identifiers in scope: true for a typedef name */
  declare scopes: Map<string, boolean>[];
  constructor(tokens: Token[]) {
    // keywords and their GNU spellings; identifiers stay identifiers
    this.toks = tokens.map(t => {
      if (t.kind === 'id') {
        // own properties only: an identifier such as `constructor` or `toString` is not a GNU spelling
        const a = Object.hasOwn(ALIASES, t.text) ? ALIASES[t.text] : undefined;
        if (a) return { ...t, text: a, kind: 'punct' as const };
        if (KEYWORDS.has(t.text) || t.text === 'typeof') return { ...t, kind: 'punct' as const };
      }
      return t;
    });
    this.i = 0;
    this.scopes = [new Map([['__builtin_va_list', true]])];
  }

  // ------------------------------------------------------------------ tokens
  peek(n = 0): Token {
    return this.toks[Math.min(this.i + n, this.toks.length - 1)];
  }
  at(): Pos {
    return posOf(this.peek());
  }
  next(): Token {
    const t = this.peek();
    if (t.kind !== 'eof') this.i++;
    return t;
  }
  is(text: string, n = 0): boolean {
    const t = this.peek(n);
    return t.kind === 'punct' && t.text === text;
  }
  accept(text: string): boolean {
    if (this.is(text)) {
      this.i++;
      return true;
    }
    return false;
  }
  expect(text: string, what?: string): Token {
    if (!this.is(text)) {
      const t = this.peek();
      fail(posOf(t), `expected '${text}'${what ? ` ${what}` : ''}${t.kind === 'eof' ? ' at end of input' : ` before '${t.text}'`}`);
    }
    return this.next();
  }
  ident(what: string): Token {
    const t = this.peek();
    if (t.kind !== 'id') fail(posOf(t), `expected ${what}${t.kind === 'eof' ? ' at end of input' : ` before '${t.text}'`}`);
    return this.next();
  }

  // ------------------------------------------------------------------ scopes
  push(): void {
    this.scopes.push(new Map());
  }
  pop(): void {
    this.scopes.pop();
  }
  declare_(name: string, typedef: boolean): void {
    this.scopes[this.scopes.length - 1].set(name, typedef);
  }
  isTypedef(name: string): boolean {
    for (let k = this.scopes.length - 1; k >= 0; k--) {
      const v = this.scopes[k].get(name);
      if (v !== undefined) return v;
    }
    return false;
  }
  /** does a type name (or declaration specifiers) start at token n? */
  startsType(n = 0): boolean {
    const t = this.peek(n);
    if (t.kind === 'id') return this.isTypedef(t.text) || t.text === '__attribute__' || t.text === '__attribute' || (t.text === '__extension__' && this.startsType(n + 1));
    if (t.kind !== 'punct') return false;
    return TYPE_WORDS.has(t.text) || QUAL_WORDS.has(t.text) || ['struct', 'union', 'enum', 'typeof', '_Alignas'].includes(t.text);
  }
  startsDecl(): boolean {
    const t = this.peek();
    if (t.kind === 'punct' && (STORAGE_WORDS.has(t.text) || ['inline', '_Noreturn', '_Static_assert'].includes(t.text))) return true;
    if (t.kind === 'id' && t.text === '__extension__') return this.startsDecl1();
    return this.startsType();
  }
  startsDecl1(): boolean {
    this.i++;
    const r = this.startsDecl();
    this.i--;
    return r;
  }

  // ------------------------------------------------------------------ translation unit
  unit(): External[] {
    const out: External[] = [];
    while (this.peek().kind !== 'eof') {
      if (this.accept(';')) continue;
      if (this.peek().kind === 'id' && this.peek().text === '__extension__') {
        this.i++;
        continue;
      }
      out.push(this.external());
    }
    return out;
  }

  external(): External {
    const pos = this.at();
    if (this.is('_Static_assert')) return this.staticAssert();
    if (this.peek().kind === 'id' && this.peek().text === '__asm__') fail(pos, 'file-scope asm is not supported');
    // C89's implicit int: at file scope an identifier that is not a type name can only start a declarator (also
    // after attributes: `__attribute__((noinline)) f(int i) { … }`)
    const lead = this.attributes();
    const spec = this.peek().kind === 'id' && !this.startsDecl() ? this.implicitInt(pos) : this.declSpec(true);
    spec.attrs.unshift(...lead);
    if (this.accept(';')) return { k: 'decl', spec, decls: [], pos };
    const d = this.declarator(false);
    const fpart = d.parts.length && d.parts[0].k === 'func' ? d.parts[0] : null;
    if (fpart && fpart.names && fpart.names.length && (this.startsDecl() || this.is('{'))) return this.krDef(spec, d, pos);
    if (fpart && (this.is('{') || this.startsType())) {
      if (!this.is('{')) fail(this.at(), 'expected a function body');
      this.declare_(d.name!, false);
      return this.funcDef(spec, d, pos);
    }
    return this.declRest(spec, d, pos);
  }

  /** declaration specifiers that are not written: int */
  implicitInt(pos: Pos): DeclSpec {
    return {
      storage: null, threadLocal: false, inline: false, noreturn: false, quals: noQuals(), type: { k: 'base', name: 'int', pos },
      align: [], attrs: [], pos, implicitInt: true,
    };
  }

  /**
   * an old-style (K&R) definition (C11 6.9.1): `f(a, b) int a; char *b; { … }`. The declarations between the
   * declarator and the body give the parameters' types; a parameter not declared there is int.
   */
  krDef(spec: DeclSpec, d: Declarator, pos: Pos): FuncDef {
    const fpart = d.parts[0] as DeclPart & { k: 'func' };
    const names = fpart.names!;
    this.declare_(d.name!, false);
    this.push();
    const decls: Decl[] = [];
    while (!this.is('{')) decls.push(this.declaration());
    const declared = new Map<string, ParamDecl>();
    for (const dd of decls) {
      if (dd.k !== 'decl') fail(dd.pos, 'only declarations of parameters may come before the function body');
      for (const x of dd.decls) {
        const n = x.decl.name;
        if (!n) continue;
        if (!names.some(m => m.name === n)) fail(x.decl.pos, `parameter named '${n}' is missing`);
        if (declared.has(n)) fail(x.decl.pos, `redefinition of parameter '${n}'`);
        if (x.init) fail(x.decl.pos, `parameter '${n}' cannot have an initializer`);
        declared.set(n, { spec: dd.spec, decl: x.decl, pos: x.decl.pos });
      }
    }
    const params = names.map(
      n => declared.get(n.name) ?? { spec: this.implicitInt(n.pos), decl: { name: n.name, pos: n.pos, parts: [], attrs: [] }, pos: n.pos },
    );
    for (const p of params) this.declare_(p.decl.name!, false);
    const body = this.block(false);
    this.pop();
    const decl: Declarator = { ...d, parts: [{ ...fpart, params, kr: true }, ...d.parts.slice(1)] };
    return { k: 'funcdef', spec, decl, body, pos };
  }

  funcDef(spec: DeclSpec, decl: Declarator, pos: Pos): FuncDef {
    const fpart = decl.parts[0] as DeclPart & { k: 'func' };
    this.push();
    for (const p of fpart.params) if (p.decl.name) this.declare_(p.decl.name, false);
    const body = this.block(false);
    this.pop();
    return { k: 'funcdef', spec, decl, body, pos };
  }

  staticAssert(): Decl {
    const pos = this.at();
    this.expect('_Static_assert');
    this.expect('(');
    const cond = this.assignExpr();
    let msg: string | null = null;
    if (this.accept(',')) {
      const s = this.primary();
      if (s.k !== 'str') fail(s.pos, 'expected a string literal');
      msg = String.fromCharCode(...(s as Expr & { k: 'str' }).units.slice(0, -1));
    }
    this.expect(')');
    this.expect(';');
    return { k: 'static_assert', cond, msg, pos };
  }

  /** a declaration after its specifiers (the first declarator may already be read) */
  declaration(): Decl {
    const pos = this.at();
    if (this.is('_Static_assert')) return this.staticAssert();
    const spec = this.declSpec(true);
    if (this.accept(';')) return { k: 'decl', spec, decls: [], pos };
    return this.declRest(spec, this.declarator(false), pos);
  }

  declRest(spec: DeclSpec, first: Declarator, pos: Pos): Decl {
    const decls: InitDecl[] = [];
    let d = first;
    for (;;) {
      let asm: string | null = null;
      if (this.peek().kind === 'id' && (this.peek().text === '__asm__' || this.peek().text === 'asm' || this.peek().text === '__asm')) {
        this.i++;
        this.expect('(');
        const s = this.primary();
        if (s.k !== 'str') fail(s.pos, 'expected a string literal in asm label');
        asm = String.fromCharCode(...(s as Expr & { k: 'str' }).units.slice(0, -1));
        this.expect(')');
        d.attrs.push(...this.attributes());
      }
      if (d.name) this.declare_(d.name, spec.storage === 'typedef');
      if (d.parts.length && d.parts[0].k === 'func' && this.is('{')) fail(this.at(), 'nested functions are not supported');
      let init: Init | null = null;
      if (this.accept('=')) init = this.initializer();
      decls.push({ decl: d, init, asm });
      if (!this.accept(',')) break;
      d = this.declarator(false);
    }
    this.expect(';', 'after declaration');
    return { k: 'decl', spec, decls, pos };
  }

  // ------------------------------------------------------------------ declaration specifiers
  /** GNU `__attribute__((…))` and C23 `[[…]]` attribute lists (`[[gnu::noipa]]` is `noipa`) */
  attributes(): Attr[] {
    const out: Attr[] = [];
    for (;;) {
      if (this.peek().kind === 'id' && (this.peek().text === '__attribute__' || this.peek().text === '__attribute')) {
        this.i++;
        this.expect('(');
        this.expect('(');
        while (!this.is(')')) {
          if (this.accept(',')) continue;
          this.attribute(out);
        }
        this.expect(')');
        this.expect(')');
      } else if (this.is('[') && this.is('[', 1)) {
        this.i += 2;
        while (!(this.is(']') && this.is(']', 1))) {
          if (this.accept(',')) continue;
          this.attribute(out);
        }
        this.i += 2;
      } else return out;
    }
  }

  /** one attribute: a name (after an optional `namespace::`) and its arguments */
  attribute(out: Attr[]): void {
    let nt = this.next();
    if (this.is(':') && this.is(':', 1)) {
      this.i += 2;
      nt = this.next();
    }
    const pos = posOf(nt);
    const name = nt.text.replace(/^__(.*)__$/, '$1');
    // attributes that change what the program means are refused, not ignored: vector types (every operator),
    // scalar_storage_order (byte order), cleanup and destructor (calls the program does not write), transparent_union
    // (how arguments are passed). alias, weak and constructor are the linker's and the start-up code's (link.ts)
    if (name === 'vector_size') fail(posOf(nt), 'vector types (__attribute__((vector_size))) are not supported');
    if (['scalar_storage_order', 'cleanup', 'destructor', 'transparent_union'].includes(name))
      fail(posOf(nt), `__attribute__((${name})) is not supported`);
    const args: (string | Expr)[] = [];
    if (this.accept('(')) {
      while (!this.is(')')) {
        if (this.peek().kind === 'str') {
          const s = this.primary() as Expr & { k: 'str' };
          args.push(String.fromCharCode(...s.units.slice(0, -1)));
        } else if (this.peek().kind === 'id' && !this.isTypedef(this.peek().text) && (this.is(',', 1) || this.is(')', 1)))
          args.push(this.next().text);
        else args.push(this.assignExpr());
        if (!this.accept(',')) break;
      }
      this.expect(')');
    }
    out.push({ name, args, pos });
  }

  declSpec(allowStorage: boolean): DeclSpec {
    const pos = this.at();
    const quals = noQuals();
    const spec: DeclSpec = {
      storage: null, threadLocal: false, inline: false, noreturn: false, quals,
      type: { k: 'base', name: 'int', pos }, align: [], attrs: [], pos,
    };
    const counts: Record<string, number> = {};
    let other: TypeSpec | null = null;
    let any = false;
    for (;;) {
      spec.attrs.push(...this.attributes());
      const t = this.peek();
      if (t.kind === 'id' && t.text === '__extension__') {
        this.i++;
        continue;
      }
      if (t.kind === 'id') {
        if (!other && !Object.keys(counts).length && this.isTypedef(t.text)) {
          this.i++;
          other = { k: 'typedef', name: t.text, pos: posOf(t) };
          any = true;
          continue;
        }
        break;
      }
      if (t.kind !== 'punct') break;
      const w = t.text;
      if (STORAGE_WORDS.has(w)) {
        if (!allowStorage) fail(posOf(t), `storage class '${w}' is not allowed here`);
        this.i++;
        if (w === '_Thread_local') spec.threadLocal = true;
        else {
          if (spec.storage) fail(posOf(t), 'cannot combine storage classes');
          spec.storage = w as DeclSpec['storage'];
        }
        any = true;
        continue;
      }
      if (w === '_Atomic' && this.is('(', 1)) {
        // the _Atomic(T) type specifier is T, as the _Atomic qualifier is dropped: a wasm32 module has one thread, so
        // every access is atomic (C11 6.7.2.4; clang's single-threaded wasm32 lowers atomics to plain accesses too)
        if (other || Object.keys(counts).length) fail(posOf(t), `cannot combine '_Atomic(...)' with the previous type specifier`);
        this.i += 2;
        other = { k: 'typeof', expr: null, type: this.typeName(), pos: posOf(t) };
        this.expect(')');
        any = true;
        continue;
      }
      if (QUAL_WORDS.has(w)) {
        this.i++;
        if (w === 'const') quals.const = true;
        else if (w === 'volatile') quals.volatile = true;
        else if (w === 'restrict') quals.restrict = true;
        else quals.atomic = true;
        any = true;
        continue;
      }
      if (w === 'inline') {
        this.i++;
        spec.inline = true;
        any = true;
        continue;
      }
      if (w === '_Noreturn') {
        this.i++;
        spec.noreturn = true;
        any = true;
        continue;
      }
      if (w === '_Alignas') {
        this.i++;
        this.expect('(');
        spec.align.push(this.startsType() ? this.typeName() : this.condExpr());
        this.expect(')');
        any = true;
        continue;
      }
      if (TYPE_WORDS.has(w)) {
        if (other) fail(posOf(t), `cannot combine '${w}' with the previous type specifier`);
        this.i++;
        counts[w] = (counts[w] ?? 0) + 1;
        any = true;
        continue;
      }
      if (w === 'struct' || w === 'union' || w === 'enum' || w === 'typeof') {
        if (other || Object.keys(counts).length) fail(posOf(t), `cannot combine '${w}' with the previous type specifier`);
        other = w === 'enum' ? this.enumSpec() : w === 'typeof' ? this.typeofSpec() : this.structSpec();
        any = true;
        continue;
      }
      break;
    }
    if (!any) fail(pos, `expected a type specifier before '${this.peek().text}'`);
    if (other) spec.type = other;
    else spec.type = { k: 'base', name: baseName(counts, pos), pos };
    return spec;
  }

  typeofSpec(): TypeSpec {
    const pos = this.at();
    this.expect('typeof');
    this.expect('(');
    let r: TypeSpec;
    if (this.startsType()) r = { k: 'typeof', expr: null, type: this.typeName(), pos };
    else r = { k: 'typeof', expr: this.expr(), type: null, pos };
    this.expect(')');
    return r;
  }

  structSpec(): TypeSpec {
    const pos = this.at();
    const union = this.next().text === 'union';
    const attrs = this.attributes();
    let tag: string | null = null;
    if (this.peek().kind === 'id') tag = this.next().text;
    if (!this.is('{')) {
      if (!tag) fail(this.at(), `expected '{' or a tag after '${union ? 'union' : 'struct'}'`);
      return { k: 'struct', union, tag, members: null, attrs, pos };
    }
    const pack = this.peek().pack;
    this.expect('{');
    const members: MemberDecl[] = [];
    while (!this.accept('}')) {
      if (this.accept(';')) continue;
      const mpos = this.at();
      if (this.is('_Static_assert')) {
        this.staticAssert();
        continue;
      }
      const spec = this.declSpec(false);
      const decls: { decl: Declarator; width: Expr | null }[] = [];
      if (!this.is(';')) {
        for (;;) {
          let decl: Declarator;
          if (this.is(':')) decl = { name: null, pos: this.at(), parts: [], attrs: [] };
          else decl = this.declarator(false);
          let width: Expr | null = null;
          if (this.accept(':')) width = this.condExpr();
          decl.attrs.push(...this.attributes());
          decls.push({ decl, width });
          if (!this.accept(',')) break;
        }
      }
      this.expect(';', 'after struct member');
      members.push({ spec, decls, pos: mpos });
    }
    attrs.push(...this.attributes());
    return { k: 'struct', union, tag, members, attrs, pos, ...(pack !== undefined ? { pack } : {}) };
  }

  enumSpec(): TypeSpec {
    const pos = this.at();
    this.expect('enum');
    this.attributes();
    let tag: string | null = null;
    if (this.peek().kind === 'id') tag = this.next().text;
    if (!this.accept('{')) {
      if (!tag) fail(this.at(), "expected '{' or a tag after 'enum'");
      return { k: 'enum', tag, items: null, pos };
    }
    const items: EnumItem[] = [];
    while (!this.accept('}')) {
      const t = this.ident('an enumerator');
      this.attributes();
      let value: Expr | null = null;
      if (this.accept('=')) value = this.condExpr();
      items.push({ name: t.text, value, pos: posOf(t) });
      this.declare_(t.text, false);
      if (!this.accept(',')) {
        this.expect('}', 'after enumerator list');
        break;
      }
    }
    this.attributes();
    return { k: 'enum', tag, items, pos };
  }

  // ------------------------------------------------------------------ declarators
  quals(): Quals {
    const q = noQuals();
    for (;;) {
      this.attributes();
      if (this.accept('const')) q.const = true;
      else if (this.accept('volatile')) q.volatile = true;
      else if (this.accept('restrict')) q.restrict = true;
      else if (this.accept('_Atomic')) q.atomic = true;
      else if (this.peek().kind === 'id' && /^__(ptr32|ptr64|unaligned)$/.test(this.peek().text)) this.i++;
      else return q;
    }
  }

  /** a declarator; abstract (no name) when `abstract` is true and none is given */
  declarator(abstract: boolean): Declarator {
    const ptrs: DeclPart[] = [];
    const attrs: Attr[] = [];
    for (;;) {
      attrs.push(...this.attributes());
      if (!this.accept('*')) break;
      ptrs.push({ k: 'ptr', quals: this.quals() });
    }
    let name: string | null = null;
    let pos = this.at();
    let inner: DeclPart[] = [];
    if (this.is('(') && this.nestedDeclarator(abstract)) {
      this.i++;
      const d = this.declarator(abstract);
      this.expect(')');
      name = d.name;
      pos = d.pos;
      inner = d.parts;
      attrs.push(...d.attrs);
    } else if (this.peek().kind === 'id') {
      const t = this.next();
      name = t.text;
      pos = posOf(t);
    } else if (!abstract) fail(this.at(), `expected an identifier or '(' before '${this.peek().text}'`);
    attrs.push(...this.attributes());
    const suffixes = this.suffixes();
    attrs.push(...this.attributes());
    return { name, pos, parts: [...inner, ...suffixes, ...ptrs.reverse()], attrs };
  }

  /** after a `(` in a declarator: a nested declarator (not a parameter list)? */
  nestedDeclarator(abstract: boolean): boolean {
    if (!abstract) return true;
    // skip attributes: `(__attribute__((x)) *)` is a nested declarator, `(__attribute__((x)) int)` parameters
    let n = 1;
    while (this.peek(n).kind === 'id' && /^__attribute(__)?$/.test(this.peek(n).text) && this.peek(n + 1).text === '(') {
      let d = 0;
      n++;
      do {
        const x = this.peek(n++);
        if (x.kind === 'eof') return false;
        if (x.text === '(') d++;
        else if (x.text === ')') d--;
      } while (d > 0);
    }
    const t = this.peek(n);
    if (t.kind === 'punct' && (t.text === ')' || t.text === '...')) return false;
    // `(T)` in an abstract declarator is a parameter list
    if (this.startsType(n)) return false;
    return t.kind === 'punct' && (t.text === '*' || t.text === '(' || t.text === '[' || t.text === '^');
  }

  suffixes(): DeclPart[] {
    const out: DeclPart[] = [];
    for (;;) {
      const pos = this.at();
      if (this.accept('[')) {
        this.quals();
        this.accept('static');
        this.quals();
        let size: Expr | null = null;
        let star = false;
        if (this.is('*') && this.is(']', 1)) {
          this.i++;
          star = true;
        } else if (!this.is(']')) size = this.assignExpr();
        this.expect(']');
        out.push({ k: 'array', size, star, pos });
      } else if (this.accept('(')) {
        out.push(this.params(pos));
      } else return out;
    }
  }

  params(pos: Pos): DeclPart {
    const params: ParamDecl[] = [];
    let variadic = false;
    if (this.accept(')')) return { k: 'func', params, variadic, proto: false, pos };
    if (this.is('void') && this.is(')', 1)) {
      this.i += 2;
      return { k: 'func', params, variadic, proto: true, pos };
    }
    if (this.peek().kind === 'id' && !this.isTypedef(this.peek().text)) {
      // an identifier list: an old-style declarator (its types come from a K&R definition's declarations)
      const names: { name: string; pos: Pos }[] = [];
      while (!this.accept(')')) {
        const at = this.at();
        names.push({ name: this.ident('a parameter name').text, pos: at });
        if (!this.accept(',')) {
          this.expect(')');
          break;
        }
      }
      return { k: 'func', params, variadic, proto: false, pos, names };
    }
    this.push();
    for (;;) {
      if (this.accept('...')) {
        variadic = true;
        break;
      }
      const ppos = this.at();
      const spec = this.declSpec(true);
      const decl = this.declarator(true);
      if (decl.name) this.declare_(decl.name, false);
      params.push({ spec, decl, pos: ppos });
      if (!this.accept(',')) break;
    }
    this.pop();
    this.expect(')', 'after parameter list');
    return { k: 'func', params, variadic, proto: true, pos };
  }

  typeName(): TypeName {
    const pos = this.at();
    const spec = this.declSpec(false);
    const decl = this.declarator(true);
    if (decl.name) fail(decl.pos, 'a type name cannot declare an identifier');
    return { spec, decl, pos };
  }

  // ------------------------------------------------------------------ initializers
  initializer(): Init {
    const pos = this.at();
    if (!this.accept('{')) return { k: 'expr', e: this.assignExpr(), pos };
    const items: { desig: Designator[]; init: Init }[] = [];
    while (!this.accept('}')) {
      const desig: Designator[] = [];
      for (;;) {
        const dpos = this.at();
        if (this.accept('[')) {
          const index = this.condExpr();
          let last: Expr | null = null;
          if (this.accept('...')) last = this.condExpr();
          this.expect(']');
          desig.push({ k: 'index', index, last, pos: dpos });
        } else if (this.is('.') && this.peek(1).kind === 'id') {
          this.i++;
          desig.push({ k: 'field', name: this.next().text, pos: dpos });
        } else if (this.peek().kind === 'id' && this.is(':', 1) && !desig.length) {
          // GNU old-style designator `field: value`
          desig.push({ k: 'field', name: this.next().text, pos: dpos });
          this.i++;
          break;
        } else break;
      }
      if (desig.length && !this.is('{') && this.toks[this.i - 1].text !== ':') this.expect('=', 'after designator');
      items.push({ desig, init: this.initializer() });
      if (!this.accept(',')) {
        this.expect('}', 'at end of initializer list');
        break;
      }
    }
    return { k: 'list', items, pos };
  }

  // ------------------------------------------------------------------ statements
  block(scope = true): Stmt & { k: 'block' } {
    const pos = this.at();
    this.expect('{');
    if (scope) this.push();
    const items: (Stmt | Decl)[] = [];
    while (!this.accept('}')) {
      if (this.peek().kind === 'eof') fail(pos, "expected '}' at end of input");
      items.push(this.blockItem());
    }
    if (scope) this.pop();
    return { k: 'block', items, pos };
  }

  blockItem(): Stmt | Decl {
    if (this.peek().kind === 'id' && this.is(':', 1)) return this.stmt();
    if (this.peek().kind === 'id' && this.peek().text === '__label__') fail(this.at(), 'local labels (__label__) are not supported');
    if ((this.peek().kind === 'id' && /^__attribute(__)?$/.test(this.peek().text)) || (this.is('[') && this.is('[', 1))) {
      // a statement attribute (`__attribute__((fallthrough));`) is an empty statement
      const save = this.i;
      const pos = this.at();
      this.attributes();
      if (this.accept(';')) return { k: 'empty', pos };
      this.i = save;
    }
    if (this.startsDecl()) {
      if (this.peek().kind === 'id' && this.peek().text === '__extension__') this.i++;
      return this.declaration();
    }
    return this.stmt();
  }

  stmt(): Stmt {
    const pos = this.at();
    const t = this.peek();
    if (t.kind === 'id' && this.is(':', 1)) {
      this.i += 2;
      this.attributes();
      if (this.is('}')) return { k: 'label', name: t.text, body: { k: 'empty', pos: this.at() }, pos };
      const body = this.startsDecl() ? this.declAsStmt() : this.stmt();
      return { k: 'label', name: t.text, body, pos };
    }
    if (t.kind === 'punct')
      switch (t.text) {
        case '{':
          return this.block();
        case ';':
          this.i++;
          return { k: 'empty', pos };
        case 'if': {
          this.i++;
          this.expect('(');
          const cond = this.expr();
          this.expect(')');
          const then = this.stmt();
          const els = this.accept('else') ? this.stmt() : null;
          return { k: 'if', cond, then, else: els, pos };
        }
        case 'while': {
          this.i++;
          this.expect('(');
          const cond = this.expr();
          this.expect(')');
          return { k: 'while', cond, body: this.stmt(), pos };
        }
        case 'do': {
          this.i++;
          const body = this.stmt();
          this.expect('while');
          this.expect('(');
          const cond = this.expr();
          this.expect(')');
          this.expect(';', "after do/while statement");
          return { k: 'do', body, cond, pos };
        }
        case 'for': {
          this.i++;
          this.expect('(');
          this.push();
          let init: Decl | Expr | null = null;
          if (this.startsDecl()) init = this.declaration();
          else {
            if (!this.is(';')) init = this.expr();
            this.expect(';');
          }
          const cond = this.is(';') ? null : this.expr();
          this.expect(';');
          const step = this.is(')') ? null : this.expr();
          this.expect(')');
          const body = this.stmt();
          this.pop();
          return { k: 'for', init, cond, step, body, pos };
        }
        case 'switch': {
          this.i++;
          this.expect('(');
          const e = this.expr();
          this.expect(')');
          return { k: 'switch', e, body: this.stmt(), pos };
        }
        case 'case': {
          this.i++;
          const value = this.condExpr();
          let last: Expr | null = null;
          if (this.accept('...')) last = this.condExpr();
          this.expect(':', 'after case label');
          const body = this.is('}') ? ({ k: 'empty', pos: this.at() } as Stmt) : this.startsDecl() ? this.declAsStmt() : this.stmt();
          return { k: 'case', value, last, body, pos };
        }
        case 'default': {
          this.i++;
          this.expect(':', "after 'default'");
          const body = this.is('}') ? ({ k: 'empty', pos: this.at() } as Stmt) : this.stmt();
          return { k: 'default', body, pos };
        }
        case 'goto': {
          this.i++;
          if (this.is('*')) fail(pos, 'computed goto is not supported');
          const name = this.ident('a label name').text;
          this.expect(';', 'after goto statement');
          return { k: 'goto', name, pos };
        }
        case 'break':
          this.i++;
          this.expect(';', "after 'break'");
          return { k: 'break', pos };
        case 'continue':
          this.i++;
          this.expect(';', "after 'continue'");
          return { k: 'continue', pos };
        case 'return': {
          this.i++;
          const e = this.is(';') ? null : this.expr();
          this.expect(';', 'after return statement');
          return { k: 'return', e, pos };
        }
      }
    if (t.kind === 'id' && (t.text === '__asm__' || t.text === 'asm' || t.text === '__asm')) return this.asmStmt();
    const e = this.expr();
    this.expect(';', 'after expression');
    return { k: 'expr', e, pos };
  }

  /** `asm [volatile] ( "template" [: outputs [: inputs [: clobbers]]] );` (sema decides what it can do with it) */
  asmStmt(): Stmt {
    const pos = this.at();
    this.i++;
    while (['volatile', '__volatile__', '__volatile', 'inline', '__inline__', '__inline', 'goto'].includes(this.peek().text)) this.i++;
    this.expect('(');
    const str = (): string => {
      const s = this.primary();
      if (s.k !== 'str') return fail(s.pos, 'expected a string literal in asm');
      return String.fromCharCode(...s.units.slice(0, -1));
    };
    const template = str();
    const operands = (): { constraint: string; e: Expr }[] => {
      const out: { constraint: string; e: Expr }[] = [];
      if (!this.accept(':')) return out;
      while (this.peek().kind === 'str' || this.is('[')) {
        if (this.accept('[')) {
          this.next();
          this.expect(']');
        }
        const constraint = str();
        this.expect('(');
        const e = this.expr();
        this.expect(')');
        out.push({ constraint, e });
        if (!this.accept(',')) break;
      }
      return out;
    };
    const outputs = operands();
    const inputs = this.is(':') ? operands() : [];
    const clobbers: string[] = [];
    if (this.accept(':'))
      while (this.peek().kind === 'str') {
        clobbers.push(str());
        if (!this.accept(',')) break;
      }
    this.expect(')');
    this.expect(';', 'after asm statement');
    return { k: 'asm', template, outputs, inputs, clobbers, pos };
  }

  /** a declaration where C wants a statement (after a label): wrapped in a block that does not open a scope */
  declAsStmt(): Stmt {
    const pos = this.at();
    return { k: 'block', items: [this.declaration()], pos, noScope: true };
  }

  // ------------------------------------------------------------------ expressions
  expr(): Expr {
    let e = this.assignExpr();
    while (this.is(',')) {
      const pos = this.at();
      this.i++;
      e = { k: 'comma', l: e, r: this.assignExpr(), pos };
    }
    return e;
  }

  assignExpr(): Expr {
    const l = this.condExpr();
    const t = this.peek();
    if (t.kind === 'punct' && ['=', '*=', '/=', '%=', '+=', '-=', '<<=', '>>=', '&=', '^=', '|='].includes(t.text)) {
      this.i++;
      return { k: 'assign', op: t.text, l, r: this.assignExpr(), pos: posOf(t) };
    }
    return l;
  }

  condExpr(): Expr {
    const c = this.binary(0);
    if (!this.is('?')) return c;
    const pos = this.at();
    this.i++;
    // GNU `a ?: b`
    const a = this.is(':') ? c : this.expr();
    this.expect(':', 'in conditional expression');
    return { k: 'cond', c, a, b: this.condExpr(), pos };
  }

  static PREC: Record<string, number> = {
    '||': 1, '&&': 2, '|': 3, '^': 4, '&': 5, '==': 6, '!=': 6, '<': 7, '>': 7, '<=': 7, '>=': 7, '<<': 8, '>>': 8,
    '+': 9, '-': 9, '*': 10, '/': 10, '%': 10,
  };

  binary(min: number): Expr {
    let l = this.cast();
    for (;;) {
      const t = this.peek();
      const p = t.kind === 'punct' ? Parser.PREC[t.text] : undefined;
      if (!p || p <= min) return l;
      this.i++;
      l = { k: 'binary', op: t.text, l, r: this.binary(p), pos: posOf(t) };
    }
  }

  cast(): Expr {
    if (this.is('(') && this.startsType(1)) {
      const pos = this.at();
      this.i++;
      const type = this.typeName();
      this.expect(')');
      if (this.is('{')) return this.postfixOps({ k: 'compound', type, init: this.initializer(), pos });
      return { k: 'cast', type, e: this.cast(), pos };
    }
    return this.unary();
  }

  unary(): Expr {
    const t = this.peek();
    const pos = posOf(t);
    if (t.kind === 'id' && t.text === '__extension__') {
      this.i++;
      return this.cast();
    }
    if (t.kind === 'punct')
      switch (t.text) {
        case '++':
        case '--':
          this.i++;
          return { k: 'unary', op: t.text, e: this.unary(), pos };
        case '&':
        case '*':
        case '+':
        case '-':
        case '~':
        case '!':
          this.i++;
          return { k: 'unary', op: t.text, e: this.cast(), pos };
        case '&&':
          fail(pos, 'the address of a label (&&label) is not supported');
          break;
        case 'sizeof':
        case '_Alignof': {
          this.i++;
          const kind = t.text === 'sizeof' ? 'sizeof' : 'alignof';
          if (this.is('(') && this.startsType(1)) {
            this.i++;
            const type = this.typeName();
            this.expect(')');
            if (this.is('{')) {
              const e = this.postfixOps({ k: 'compound', type, init: this.initializer(), pos });
              return { k: kind, e, type: null, pos };
            }
            return { k: kind, e: null, type, pos };
          }
          return { k: kind, e: this.unary(), type: null, pos };
        }
      }
    return this.postfix();
  }

  postfix(): Expr {
    return this.postfixOps(this.primary());
  }

  postfixOps(e: Expr): Expr {
    for (;;) {
      const t = this.peek();
      const pos = posOf(t);
      if (t.kind !== 'punct') return e;
      switch (t.text) {
        case '[': {
          this.i++;
          const i = this.expr();
          this.expect(']');
          e = { k: 'index', a: e, i, pos };
          continue;
        }
        case '(': {
          this.i++;
          const args: Expr[] = [];
          if (!this.is(')'))
            for (;;) {
              args.push(this.assignExpr());
              if (!this.accept(',')) break;
            }
          this.expect(')', 'after call arguments');
          e = { k: 'call', f: e, args, pos };
          continue;
        }
        case '.':
        case '->': {
          this.i++;
          const name = this.ident('a member name').text;
          e = { k: 'member', e, name, arrow: t.text === '->', pos };
          continue;
        }
        case '++':
        case '--':
          this.i++;
          e = { k: 'postfix', op: t.text, e, pos };
          continue;
      }
      return e;
    }
  }

  primary(): Expr {
    const t = this.peek();
    const pos = posOf(t);
    switch (t.kind) {
      case 'num':
        this.i++;
        return numberLiteral(t);
      case 'char': {
        this.i++;
        const prefix = t.text[0] === "'" ? '' : t.text.slice(0, t.text.indexOf("'"));
        return { k: 'char', value: charValue(t.text, pos), prefix, pos };
      }
      case 'str': {
        // adjacent string literals are one (translation phase 6); the widest prefix wins
        const parts: Token[] = [];
        while (this.peek().kind === 'str') parts.push(this.next());
        let prefix = '';
        for (const p of parts) {
          const pre = p.text.slice(0, p.text.indexOf('"'));
          if (pre && pre !== 'u8') {
            if (prefix && prefix !== 'u8' && prefix !== pre) fail(posOf(p), 'unsupported concatenation of differently prefixed string literals');
            prefix = pre;
          } else if (pre === 'u8' && !prefix) prefix = 'u8';
        }
        const bits = prefix === 'L' || prefix === 'U' ? 32 : prefix === 'u' ? 16 : 8;
        const units: number[] = [];
        for (const p of parts) units.push(...decodeEscapes(p.text.slice(p.text.indexOf('"') + 1, -1), posOf(p), bits));
        units.push(0);
        return { k: 'str', units, prefix: prefix === 'u8' ? '' : prefix, pos };
      }
      case 'id': {
        this.i++;
        if (t.text === '__builtin_va_arg') {
          this.expect('(');
          const ap = this.assignExpr();
          this.expect(',');
          const type = this.typeName();
          this.expect(')');
          return { k: 'va_arg', ap, type, pos };
        }
        if (t.text === '__builtin_types_compatible_p') {
          this.expect('(');
          const a = this.typeName();
          this.expect(',');
          const b = this.typeName();
          this.expect(')');
          return { k: 'typescompat', a, b, pos };
        }
        if (t.text === '__builtin_offsetof') {
          this.expect('(');
          const type = this.typeName();
          this.expect(',');
          const path: Designator[] = [{ k: 'field', name: this.ident('a member name').text, pos: this.at() }];
          for (;;) {
            const dpos = this.at();
            if (this.accept('.')) path.push({ k: 'field', name: this.ident('a member name').text, pos: dpos });
            else if (this.accept('[')) {
              path.push({ k: 'index', index: this.expr(), last: null, pos: dpos });
              this.expect(']');
            } else break;
          }
          this.expect(')');
          return { k: 'offsetof', type, path, pos };
        }
        return { k: 'ident', name: t.text, pos };
      }
      case 'punct':
        if (t.text === '(') {
          this.i++;
          if (this.is('{')) {
            const body = this.block();
            this.expect(')');
            return { k: 'stmtexpr', body, pos };
          }
          const e = this.expr();
          this.expect(')');
          return e;
        }
        if (t.text === '_Generic') {
          this.i++;
          this.expect('(');
          const e = this.assignExpr();
          const assocs: { type: TypeName | null; e: Expr }[] = [];
          while (this.accept(',')) {
            let type: TypeName | null = null;
            if (!this.accept('default')) type = this.typeName();
            this.expect(':');
            assocs.push({ type, e: this.assignExpr() });
          }
          this.expect(')');
          return { k: 'generic', e, assocs, pos };
        }
    }
    return fail(pos, t.kind === 'eof' ? 'expected an expression at end of input' : `expected an expression before '${t.text}'`);
  }
}

function baseName(c: Record<string, number>, pos: Pos): BaseName {
  const n = (k: string) => c[k] ?? 0;
  const keys = Object.keys(c);
  for (const k of keys) if (c[k] > 1 && k !== 'long') fail(pos, `duplicate '${k}'`);
  if (n('signed') && n('unsigned')) fail(pos, "cannot combine 'signed' and 'unsigned'");
  const u = n('unsigned') > 0;
  const only = (...allowed: string[]) => {
    for (const k of keys) if (!allowed.includes(k)) fail(pos, `cannot combine '${k}' with ${allowed[0]}`);
  };
  if (n('_Complex')) {
    // C11 6.7.2: float, double or long double _Complex; `_Complex` alone is `double _Complex` (GNU)
    for (const k of keys) if (!['_Complex', 'float', 'double', 'long'].includes(k)) fail(pos, `_Complex ${k} (a complex integer type) is not supported`);
    if (n('float')) return only('_Complex', 'float'), 'cfloat';
    return n('long') ? 'cldouble' : 'cdouble';
  }
  if (n('void')) return only('void'), 'void';
  if (n('_Bool')) return only('_Bool'), '_Bool';
  if (n('float')) return only('float'), 'float';
  if (n('double')) {
    only('double', 'long');
    return n('long') ? 'ldouble' : 'double';
  }
  if (n('char')) {
    only('char', 'signed', 'unsigned');
    return u ? 'uchar' : n('signed') ? 'schar' : 'char';
  }
  if (n('short')) {
    only('short', 'int', 'signed', 'unsigned');
    return u ? 'ushort' : 'short';
  }
  if (n('long') > 2) fail(pos, "'long long long' is too long");
  if (n('long') === 2) return u ? 'ullong' : 'llong';
  if (n('long') === 1) return u ? 'ulong' : 'long';
  return u ? 'uint' : 'int';
}

/** a pp-number as a C constant: an integer constant (6.4.4.1) or a floating constant (6.4.4.2) */
export function numberLiteral(t: Token): Expr {
  const s = t.text;
  const pos = posOf(t);
  const im = /^(0[xX][0-9a-fA-F]+|0[bB][01]+|0[0-7]*|[1-9][0-9]*)([uUlL]*)$/.exec(s);
  if (im) {
    const digits = im[1],
      suf = im[2].toLowerCase();
    if (!/^(u?(l|ll)?|(l|ll)u)?$/.test(suf) || /lL|Ll/.test(im[2])) fail(pos, `invalid suffix '${im[2]}' on integer constant`);
    let value: bigint;
    let decimal = false;
    if (/^0[xXbB]/.test(digits)) value = BigInt(digits);
    else if (digits[0] === '0' && digits.length > 1) value = BigInt('0o' + digits.slice(1));
    else if (digits === '0') value = 0n;
    else {
      value = BigInt(digits);
      decimal = true;
    }
    if (value > 0xffffffffffffffffn) fail(pos, 'integer literal is too large to be represented in any integer type');
    const long = suf.includes('ll') ? 2 : suf.includes('l') ? 1 : 0;
    return { k: 'int', value, unsigned: suf.includes('u'), long, decimal, text: s, pos };
  }
  // a floating constant, or GNU's imaginary one (`1.0fi`, `2.0i`, `3.0if`: the suffix i or j, before or after f or l)
  const fm = /^((?:[0-9]*\.[0-9]+|[0-9]+\.?)(?:[eE][+-]?[0-9]+)?|0[xX](?:[0-9a-fA-F]*\.[0-9a-fA-F]+|[0-9a-fA-F]+\.?)[pP][+-]?[0-9]+)([iIjJ]?)([fFlL]?)([iIjJ]?)$/.exec(s);
  if (fm && (/[.eEpP]/.test(fm[1]) || /^0[xX]/.test(fm[1])) && !(fm[2] && fm[4])) {
    const body = fm[1];
    let value: number;
    if (/^0[xX]/.test(body)) value = hexFloat(body);
    else value = parseFloat(body);
    const suffix = fm[3].toLowerCase() as '' | 'f' | 'l';
    if (suffix === 'f') value = Math.fround(value);
    return { k: 'float', value, suffix, text: s, pos, ...(fm[2] || fm[4] ? { imag: true } : {}) };
  }
  return fail(pos, `invalid numeric constant '${s}'`);
}

function hexFloat(s: string): number {
  const m = /^0[xX]([0-9a-fA-F]*)\.?([0-9a-fA-F]*)[pP]([+-]?[0-9]+)$/.exec(s)!;
  const int = m[1] || '0',
    frac = m[2] || '';
  // exact: the mantissa as a BigInt, then one scaling (correct rounding for mantissas up to 2^53)
  let mant = BigInt('0x' + int + frac);
  let exp = Number(m[3]) - 4 * frac.length;
  // normalize huge mantissas to 64 significant bits, keeping a sticky bit
  while (mant >= 1n << 64n) {
    const sticky = mant & 1n;
    mant = (mant >> 1n) | sticky;
    exp++;
  }
  return Number(mant) * Math.pow(2, exp);
}
