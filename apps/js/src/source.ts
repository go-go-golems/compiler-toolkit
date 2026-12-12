// source.ts — what the listing does not give exactly, recovered from the program's source text (CTK-JS-001 design §4).
//
// V8 prints some constants in a short form: a number that is not a safe integer with six significant digits
// (`<HeapNumber 0.333333>`), a string over 1024 characters only by its length, a two-byte string with escapes of no
// fixed length, and a literal's boilerplate only by its size (`<ObjectBoilerplateDescription[8]>`,
// `<ArrayBoilerplateDescription PACKED_SMI_ELEMENTS, <FixedArray[3]>>`). The program's text has all of them. This module
// parses it (acorn: a dependency of apps/js only, design §4.1), finds the source function of each bytecode function,
// and recovers each such constant from that function's own text, checked against what V8 did print:
//
//   - a function: among the direct child functions of its parent's source function, the one whose range contains every
//     source position of its listing (siblings do not overlap);
//   - a number, a two-byte or long string: the function's literals that V8 would print exactly as it printed the
//     constant (HeapNumber::HeapNumberShortPrint, String::StringShortPrint); exactly one value must remain;
//   - a literal: the source's object and array literals that V8 materializes with CreateObjectLiteral or
//     CreateArrayLiteral, listed in the order V8's bytecode generator visits them, aligned one to one with those
//     instructions, each pair checked (kind, boilerplate size, elements kind, the shallow flag, the position bound).
//
// Nothing is guessed: whatever does not check out stays `inexact`, with the reason, and the translator refuses the
// instruction that needs it. V8's rules are those of 12.4.254.21: src/ast/ast.cc (boilerplates: InitDepthAndFlags,
// BuildBoilerplateDescription, IsCompileTimeValue), src/parsing/parser.cc (ShortcutNumericLiteralBinaryExpression,
// BuildUnaryExpression), src/parsing/parser-base.h (ParseObjectLiteral's boilerplate count),
// src/interpreter/bytecode-generator.cc (VisitObjectLiteral, BuildCreateArrayLiteral, the statements' visit order).

import { parse } from 'acorn';
import type { BytecodeFunction, Constant, LiteralValue } from './program.ts';

type Node = { type: string; start: number; end: number; [k: string]: any };

// ---------------------------------------------------------------- printing as V8 prints
/** a double as C++'s `os << x` prints it: %g with six significant digits, `nan`, `inf` (exact, round half to even) */
export function printG6(x: number): string {
  if (Number.isNaN(x)) return 'nan';
  if (!Number.isFinite(x)) return x < 0 ? '-inf' : 'inf';
  if (x === 0) return Object.is(x, -0) ? '-0' : '0';
  const neg = x < 0;
  const [digits, exp10] = exactDecimal(Math.abs(x));
  // round to six significant digits, half to even, on the exact decimal expansion
  let d = digits.slice(0, 6).padEnd(6, '0');
  let e = exp10;
  const rest = digits.slice(6);
  if (rest.length) {
    const first = rest.charCodeAt(0) - 48;
    const tail = /[1-9]/.test(rest.slice(1));
    const up = first > 5 || (first === 5 && (tail || (d.charCodeAt(5) - 48) % 2 === 1));
    if (up) {
      const n = (BigInt(d) + 1n).toString();
      if (n.length > 6) {
        d = n.slice(0, 6);
        e += 1;
      } else d = n;
    }
  }
  let s: string;
  if (e < -4 || e >= 6) {
    const m = (d[0] + '.' + d.slice(1)).replace(/\.?0+$/, '');
    s = `${m}e${e < 0 ? '-' : '+'}${String(Math.abs(e)).padStart(2, '0')}`;
  } else if (e >= 0) {
    const int = d.slice(0, e + 1);
    const frac = d.slice(e + 1).replace(/0+$/, '');
    s = frac ? `${int}.${frac}` : int;
  } else s = `0.${'0'.repeat(-e - 1)}${d}`.replace(/\.?0+$/, '');
  return neg ? `-${s}` : s;
}

/** the exact decimal digits of a positive finite double, and the power of ten of the first: x = 0.d1d2… × 10^(e+1) */
function exactDecimal(x: number): [string, number] {
  const buf = new DataView(new ArrayBuffer(8));
  buf.setFloat64(0, x);
  const hi = buf.getUint32(0), lo = buf.getUint32(4);
  const biased = (hi >>> 20) & 0x7ff;
  let mant = (BigInt(hi & 0xfffff) << 32n) | BigInt(lo);
  let exp2: number;
  if (biased === 0) exp2 = -1074;
  else {
    mant |= 1n << 52n;
    exp2 = biased - 1075;
  }
  // x = mant × 2^exp2 = (mant × 5^-exp2) × 10^exp2 when exp2 < 0
  let int: bigint, scale: number;
  if (exp2 >= 0) {
    int = mant << BigInt(exp2);
    scale = 0;
  } else {
    int = mant * 5n ** BigInt(-exp2);
    scale = exp2;
  }
  const s = int.toString();
  const digits = s.replace(/0+$/, '') || '0';
  return [digits, s.length - 1 + scale];
}

/** a HeapNumber as V8 prints it in a constant pool (HeapNumber::HeapNumberShortPrint) */
export function heapNumberText(x: number): string {
  if (Object.is(x, -0)) return '-0.0';
  if (Number.isInteger(x) && Math.abs(x) <= Number.MAX_SAFE_INTEGER) return `${x}.0`;
  return printG6(x);
}

/** a one-byte character as V8 prints it (String::PrintUC16 in the C locale) */
const oneByteChar = (c: number): string => (c === 0x0a ? '\\n' : c === 0x0d ? '\\r' : c === 0x5c ? '\\\\' : c < 0x20 || c > 0x7e ? `\\x${c.toString(16).padStart(2, '0')}` : String.fromCharCode(c));

/**
 * Whether V8 could have printed the string `s` as the constant `text` (String::StringShortPrint of an internalized
 * string, read as latin1 bytes: capture.ts). A character over 0xff is printed by `std::isprint(c)`, which glibc answers
 * for such values by reading past its table: either `\x` and its hex digits, or the character's low byte put out raw;
 * a raw zero byte ends the C string V8 builds, so the print stops there, without its closing `>` (acorn's
 * identifier tables: U+FE00). A string over 1024 characters is printed by its length only.
 */
export function printsAs(s: string, text: string): boolean {
  let twoByte = false;
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) > 0xff) twoByte = true;
  const head = `<String[${s.length}]: ${twoByte ? 'u#' : '#'}`;
  if (!text.startsWith(head)) return false;
  if (s.length > 1024) return text === `${head}...<truncated>>>`;
  const seen = new Set<number>();
  // character i of s at position pos of text: depth first over the two forms of a character over 0xff
  const work: [number, number][] = [[0, head.length]];
  while (work.length) {
    const [i, pos] = work.pop()!;
    if (seen.has(i * 65536 + pos)) continue;
    seen.add(i * 65536 + pos);
    if (i === s.length) {
      if (text.slice(pos) === '>') return true;
      continue;
    }
    const c = s.charCodeAt(i);
    if (c <= 0xff) {
      const f = oneByteChar(c);
      if (text.startsWith(f, pos)) work.push([i + 1, pos + f.length]);
      continue;
    }
    const hex = `\\x${c.toString(16)}`;
    if (text.startsWith(hex, pos)) work.push([i + 1, pos + hex.length]);
    if ((c & 0xff) === 0) {
      if (pos === text.length) return true;
    } else if (text.charCodeAt(pos) === (c & 0xff)) work.push([i + 1, pos + 1]);
  }
  return false;
}

// ---------------------------------------------------------------- the source's functions
export interface SourceFunction {
  node: Node;
  start: number;
  end: number;
  children: SourceFunction[];
}

export interface Source {
  text: string;
  root: SourceFunction;
}

const FUNCTION = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);

/** the child nodes of a node, in source order */
function childNodes(n: Node): Node[] {
  const out: Node[] = [];
  for (const k in n) {
    if (k === 'type' || k === 'start' || k === 'end' || k === 'loc' || k === 'range') continue;
    const v = n[k];
    if (Array.isArray(v)) {
      for (const x of v) if (x && typeof x.type === 'string') out.push(x);
    } else if (v && typeof v === 'object' && typeof v.type === 'string') out.push(v);
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Parse the program as the capture's driver compiles it: the body of a function (vm.compileFunction). */
export function parseSource(text: string): Source {
  const program = parse(text, { ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true, allowHashBang: true }) as unknown as Node;
  const root: SourceFunction = { node: program, start: 0, end: text.length, children: [] };
  const walk = (n: Node, fn: SourceFunction): void => {
    for (const c of childNodes(n)) {
      if (FUNCTION.has(c.type)) {
        const child: SourceFunction = { node: c, start: c.start, end: c.end, children: [] };
        fn.children.push(child);
        walk(c, child);
      } else walk(c, fn);
    }
  };
  walk(program, root);
  return { text, root };
}

/** the nodes of a function's own code: everything in it but its nested functions (whose nodes are theirs) */
function ownNodes(fn: SourceFunction): Node[] {
  const out: Node[] = [];
  const walk = (n: Node): void => {
    out.push(n);
    for (const c of childNodes(n)) if (!FUNCTION.has(c.type)) walk(c);
  };
  for (const c of childNodes(fn.node)) if (!FUNCTION.has(c.type)) walk(c);
  return out;
}

// ---------------------------------------------------------------- what V8 calls a literal
type Prim = number | string | boolean | null | bigint;

/** the value of an expression V8's parser makes a Literal (its folds included), or undefined */
export function v8Literal(n: Node | null | undefined): { value: Prim } | undefined {
  if (!n) return undefined;
  if (n.type === 'Literal') {
    if (n.regex) return undefined;
    if (n.bigint !== undefined) return { value: BigInt(n.bigint) };
    return { value: n.value as Prim };
  }
  if (n.type === 'TemplateLiteral' && n.expressions.length === 0) return { value: n.quasis[0].value.cooked as string };
  if (n.type === 'UnaryExpression') {
    const a = v8Literal(n.argument);
    if (!a) return undefined;
    if (n.operator === '!') return { value: !a.value };
    if (typeof a.value !== 'number') return undefined;
    if (n.operator === '+') return a;
    if (n.operator === '-') return { value: -a.value };
    if (n.operator === '~') return { value: ~a.value };
    return undefined;
  }
  if (n.type === 'BinaryExpression') {
    const a = v8Literal(n.left), b = v8Literal(n.right);
    if (!a || !b || typeof a.value !== 'number' || typeof b.value !== 'number') return undefined;
    const x = a.value, y = b.value;
    switch (n.operator) {
      case '+': return { value: x + y };
      case '-': return { value: x - y };
      case '*': return { value: x * y };
      case '/': return { value: x / y };
      case '%': return { value: x % y };
      case '|': return { value: x | y };
      case '&': return { value: x & y };
      case '^': return { value: x ^ y };
      case '<<': return { value: x << y };
      case '>>': return { value: x >> y };
      case '>>>': return { value: x >>> y };
      case '**': return { value: x ** y };
    }
  }
  return undefined;
}

const isMaterialized = (n: Node | null): boolean => !!n && (n.type === 'ObjectExpression' || n.type === 'ArrayExpression' || (n.type === 'Literal' && !!n.regex));
const isSmi = (x: number): boolean => Number.isInteger(x) && x >= -0x80000000 && x <= 0x7fffffff && !Object.is(x, -0);
/** a property whose key is `__proto__`, written as such (V8's PROTOTYPE property) */
export const isProto = (p: Node): boolean => p.type === 'Property' && !p.computed && !p.method && !p.shorthand && p.kind === 'init' && ((p.key.type === 'Identifier' && p.key.name === '__proto__') || (p.key.type === 'Literal' && p.key.value === '__proto__'));

/** an object or array literal as V8's boilerplate builder sees it */
export interface Shape {
  /** properties (objects) or elements (arrays) in the boilerplate: before the first computed key or spread */
  count: number;
  simple: boolean;
  shallow: boolean;
  nullProto: boolean;
  /** arrays: V8's elements kind */
  elementsKind?: string;
}

const shapes = new WeakMap<Node, Shape>();
export function shapeOf(n: Node): Shape {
  let s = shapes.get(n);
  if (s) return s;
  if (n.type === 'ObjectExpression') {
    let count = 0, computed = false, simple = true, shallow = true, nullProto = false;
    for (const p of n.properties as Node[]) {
      if (p.type === 'SpreadElement' || p.computed) {
        computed = true;
        simple = false;
        continue;
      }
      if (isProto(p)) {
        if (v8Literal(p.value)?.value === null) nullProto = true;
        else simple = false;
        continue;
      }
      if (computed) continue;
      count++;
      if (isMaterialized(p.value)) shallow = false;
      if (p.kind !== 'init' || p.method || !compileTime(p.value)) simple = false;
    }
    s = { count, simple, shallow, nullProto };
  } else {
    const els = n.elements as (Node | null)[];
    const spread = els.findIndex(e => e?.type === 'SpreadElement');
    const count = spread < 0 ? els.length : spread;
    let simple = spread < 0, shallow = true, holey = false, kind = 'SMI';
    for (let i = 0; i < count; i++) {
      const e = els[i];
      if (isMaterialized(e)) shallow = false;
      if (e === null) {
        holey = true;
        continue;
      }
      if (!compileTime(e)) {
        simple = false;
        continue;
      }
      const lit = v8Literal(e);
      if (!lit) kind = 'ELEMENTS';
      else if (typeof lit.value === 'number' && !isSmi(lit.value)) {
        if (kind === 'SMI') kind = 'DOUBLE';
      } else if (typeof lit.value !== 'number') kind = 'ELEMENTS';
    }
    const elementsKind = `${holey ? 'HOLEY' : 'PACKED'}_${kind === 'ELEMENTS' ? '' : kind + '_'}ELEMENTS`;
    s = { count, simple, shallow, nullProto: false, elementsKind };
  }
  shapes.set(n, s);
  return s;
}

/** V8's Expression::IsCompileTimeValue: a literal, or an object or array literal whose contents all are */
function compileTime(n: Node | null): boolean {
  if (!n) return false;
  if (v8Literal(n)) return true;
  if (n.type === 'ObjectExpression' || n.type === 'ArrayExpression') return shapeOf(n).simple;
  return false;
}

/** a property key as the boilerplate holds it: a name, or an array index as its digits */
function keyOf(p: Node): string | undefined {
  const k = p.key as Node;
  if (k.type === 'Identifier') return k.name;
  if (k.type === 'Literal' && (typeof k.value === 'string' || typeof k.value === 'number')) return String(k.value);
  if (k.type === 'Literal' && k.bigint !== undefined) return String(BigInt(k.bigint));
  return undefined;
}

/** the boilerplate of a compile-time value or of a literal's own boilerplate part */
export function valueOf(n: Node | null): LiteralValue {
  if (n === null) return { kind: 'hole' };
  const lit = v8Literal(n);
  if (lit) return { kind: 'value', value: lit.value };
  if ((n.type === 'ObjectExpression' || n.type === 'ArrayExpression') && shapeOf(n).simple) return boilerplateOf(n);
  return { kind: 'computed' };
}

export function boilerplateOf(n: Node): LiteralValue & { kind: 'object' | 'array' } {
  const s = shapeOf(n);
  if (n.type === 'ObjectExpression') {
    const properties: [string, LiteralValue][] = [];
    for (const p of n.properties as Node[]) {
      if (properties.length === s.count) break;
      if (p.type === 'SpreadElement' || p.computed) break;
      if (isProto(p)) continue;
      const key = keyOf(p);
      if (key === undefined) throw new Error(`a property key of kind ${p.key.type}`);
      properties.push([key, p.kind === 'init' && !p.method ? valueOf(p.value) : { kind: 'computed' }]);
    }
    return { kind: 'object', properties, nullProto: s.nullProto };
  }
  return { kind: 'array', elements: (n.elements as (Node | null)[]).slice(0, s.count).map(valueOf) };
}

// ---------------------------------------------------------------- the literals of a function, in V8's order
/** a literal V8 makes with CreateObjectLiteral or CreateArrayLiteral */
export interface LiteralSite {
  node: Node;
  kind: 'object' | 'array';
  shape: Shape;
  /** the start of its innermost enclosing statement: a position V8 printed before it is at least this */
  stmt: number;
  boilerplate: LiteralValue & { kind: 'object' | 'array' };
}

/** whether a statement contains a `break` that leaves `target` (a loop, a switch, or the statement a label names) */
function breaksOut(body: Node, label: string | null, isLoopOrSwitch: boolean): boolean {
  let found = false;
  const walk = (n: Node, depth: number): void => {
    if (found || FUNCTION.has(n.type)) return;
    if (n.type === 'BreakStatement') {
      if (n.label ? n.label.name === label : isLoopOrSwitch && depth === 0) found = true;
      return;
    }
    const inner = /^(For|ForIn|ForOf|While|DoWhile)Statement$|^SwitchStatement$/.test(n.type) ? 1 : 0;
    for (const c of childNodes(n)) walk(c, depth + inner);
  };
  walk(body, 0);
  return found;
}

const truthy = (n: Node | null | undefined): boolean | undefined => {
  const lit = v8Literal(n);
  return lit ? !!lit.value : undefined;
};

/** the literal sites of a function's own code in the order V8's bytecode generator emits them (design §4.3) */
export function literalSites(fn: SourceFunction): LiteralSite[] {
  const out: LiteralSite[] = [];
  let stmt = fn.start;
  /** whether the code after the statement just visited is dead (V8's RemainderOfBlockIsDead) */
  let dead = false;
  const emit = (node: Node, kind: 'object' | 'array'): void => {
    out.push({ node, kind, shape: shapeOf(node), stmt, boilerplate: boilerplateOf(node) });
  };
  const all = (ns: (Node | null | undefined)[]): void => {
    for (const n of ns) if (n) expr(n);
  };
  const statements = (list: Node[]): void => {
    for (const s of list) {
      statement(s);
      if (dead) break;
    }
  };
  const statement = (s: Node): void => {
    const saved = stmt;
    stmt = s.start;
    dead = false;
    switch (s.type) {
      case 'BlockStatement':
      case 'StaticBlock':
        statements(s.body);
        break;
      case 'ReturnStatement':
      case 'ThrowStatement':
        if (s.argument) expr(s.argument);
        dead = true;
        break;
      case 'BreakStatement':
      case 'ContinueStatement':
        dead = true;
        break;
      case 'IfStatement': {
        const t = truthy(s.test);
        if (t === true) statement(s.consequent);
        else if (t === false) {
          if (s.alternate) statement(s.alternate);
          else dead = false;
        } else {
          expr(s.test);
          statement(s.consequent);
          const thenDead = dead;
          dead = false;
          if (s.alternate) statement(s.alternate);
          dead = thenDead && !!s.alternate && dead;
        }
        break;
      }
      case 'ForStatement': {
        if (s.init) s.init.type === 'VariableDeclaration' ? statement(s.init) : expr(s.init);
        const t = s.test ? truthy(s.test) : true;
        if (t !== false) {
          if (s.test && t === undefined) expr(s.test);
          statement(s.body);
          if (s.update) expr(s.update);
        }
        dead = t === true && !breaksOut(s.body, null, true);
        break;
      }
      case 'WhileStatement': {
        const t = truthy(s.test);
        if (t !== false) {
          if (t === undefined) expr(s.test);
          statement(s.body);
        }
        dead = t === true && !breaksOut(s.body, null, true);
        break;
      }
      case 'DoWhileStatement': {
        statement(s.body);
        if (truthy(s.test) === undefined) expr(s.test);
        dead = truthy(s.test) === true && !breaksOut(s.body, null, true);
        break;
      }
      case 'ForInStatement':
      case 'ForOfStatement':
        expr(s.right);
        if (s.left.type === 'VariableDeclaration') pattern(s.left.declarations[0].id);
        else pattern(s.left);
        statement(s.body);
        dead = false;
        break;
      case 'SwitchStatement':
        expr(s.discriminant);
        for (const c of s.cases) if (c.test) expr(c.test);
        for (const c of s.cases) {
          dead = false;
          statements(c.consequent);
        }
        dead = false;
        break;
      case 'TryStatement':
        statement(s.block);
        if (s.handler) {
          dead = false;
          if (s.handler.param) pattern(s.handler.param);
          statement(s.handler.body);
        }
        if (s.finalizer) {
          dead = false;
          statement(s.finalizer);
        }
        dead = false;
        break;
      case 'LabeledStatement':
        statement(s.body);
        if (dead && breaksOut(s.body, s.label.name, false)) dead = false;
        break;
      case 'VariableDeclaration':
        for (const d of s.declarations) {
          if (d.init) expr(d.init);
          pattern(d.id);
        }
        break;
      case 'ExpressionStatement':
        expr(s.expression);
        break;
      case 'FunctionDeclaration':
      case 'EmptyStatement':
      case 'DebuggerStatement':
        break;
      case 'ClassDeclaration':
        klass(s);
        break;
      case 'WithStatement':
        expr(s.object);
        statement(s.body);
        dead = false;
        break;
      default:
        throw new Error(`statement ${s.type}`);
    }
    stmt = saved;
  };
  /** a binding or assignment pattern: only its defaults and computed keys hold expressions */
  const pattern = (p: Node | null): void => {
    if (!p) return;
    switch (p.type) {
      case 'Identifier':
      case 'MemberExpression':
        if (p.type === 'MemberExpression') expr(p);
        return;
      case 'AssignmentPattern':
        // ECMA-262's order, which V8's bytecode follows: a target that is a reference (a member expression) is
        // evaluated before the value and its default; a nested pattern destructures the value, so its default comes
        // first (node 22: `{ a: { b = {v: 1} } = {v: 2, w: 3} }` creates {v: 2, w: 3} first; `[o[[7, 8, 9][0]] = [1, 2]]`
        // creates [7, 8, 9] first)
        if (p.left.type === 'ObjectPattern' || p.left.type === 'ArrayPattern') {
          expr(p.right);
          pattern(p.left);
        } else {
          pattern(p.left);
          expr(p.right);
        }
        return;
      case 'ArrayPattern':
        for (const e of p.elements) pattern(e);
        return;
      case 'ObjectPattern':
        for (const q of p.properties) {
          if (q.type === 'RestElement') pattern(q.argument);
          else {
            if (q.computed) expr(q.key);
            pattern(q.value);
          }
        }
        return;
      case 'RestElement':
        pattern(p.argument);
        return;
      default:
        expr(p);
    }
  };
  const klass = (c: Node): void => {
    if (c.superClass) expr(c.superClass);
    // methods are functions of their own; field initializers and static blocks are V8's synthetic functions
    for (const m of c.body.body) if (m.computed) expr(m.key);
  };
  const args = (list: Node[]): void => {
    const spreads = list.map((a, i) => (a.type === 'SpreadElement' ? i : -1)).filter(i => i >= 0);
    // a spread that is not the last argument alone: V8 builds the arguments as an array literal
    const asArray = spreads.length > 1 || (spreads.length === 1 && spreads[0] !== list.length - 1);
    if (asArray && list[0].type !== 'SpreadElement') {
      const fake = { type: 'ArrayExpression', start: list[0].start, end: list[list.length - 1].end, elements: list } as Node;
      expr(fake);
    } else all(list);
  };
  const expr = (n: Node): void => {
    switch (n.type) {
      case 'ObjectExpression': {
        const props = n.properties as Node[];
        if (!props.length) return;
        if (props[0].type === 'SpreadElement') {
          for (const p of props) prop(p, false);
          return;
        }
        emit(n, 'object');
        let inBoilerplate = true;
        for (const p of props) {
          if (p.type === 'SpreadElement' || p.computed) inBoilerplate = false;
          prop(p, inBoilerplate);
        }
        return;
      }
      case 'ArrayExpression': {
        const els = n.elements as (Node | null)[];
        if (!els.length) return;
        if (els[0]?.type === 'SpreadElement') {
          all(els);
          return;
        }
        emit(n, 'array');
        let inBoilerplate = true;
        for (const e of els) {
          if (e?.type === 'SpreadElement') inBoilerplate = false;
          if (!e || (inBoilerplate && compileTime(e))) continue;
          expr(e);
        }
        return;
      }
      case 'SpreadElement':
        expr(n.argument);
        return;
      case 'FunctionExpression':
      case 'ArrowFunctionExpression':
        return;
      case 'ClassExpression':
        klass(n);
        return;
      case 'ConditionalExpression': {
        const t = truthy(n.test);
        if (t === true) expr(n.consequent);
        else if (t === false) expr(n.alternate);
        else all([n.test, n.consequent, n.alternate]);
        return;
      }
      case 'LogicalExpression': {
        const t = truthy(n.left);
        const lit = v8Literal(n.left);
        if (n.operator === '||' && t !== undefined) return t ? expr(n.left) : expr(n.right);
        if (n.operator === '&&' && t !== undefined) return t ? expr(n.right) : expr(n.left);
        if (n.operator === '??' && lit) return lit.value === null ? expr(n.right) : expr(n.left);
        all([n.left, n.right]);
        return;
      }
      case 'AssignmentExpression':
        if (n.left.type === 'ObjectPattern' || n.left.type === 'ArrayPattern') {
          expr(n.right);
          pattern(n.left);
        } else all([n.left, n.right]);
        return;
      case 'CallExpression':
      case 'NewExpression':
        expr(n.callee);
        args(n.arguments);
        return;
      default:
        for (const c of childNodes(n)) expr(c);
    }
  };
  const prop = (p: Node, inBoilerplate: boolean): void => {
    if (p.type === 'SpreadElement') return expr(p.argument);
    if (p.computed) expr(p.key);
    if (isProto(p)) {
      if (v8Literal(p.value)?.value !== null) expr(p.value);
      return;
    }
    if (inBoilerplate && p.kind === 'init' && !p.method && compileTime(p.value)) return;
    if (p.value.type === 'AssignmentPattern') return;
    expr(p.value);
  };
  const node = fn.node;
  if (node.type === 'Program') statements(node.body);
  else {
    for (const p of node.params) pattern(p);
    if (node.body.type === 'BlockStatement') statements(node.body.body);
    else expr(node.body);
  }
  return out;
}

// ---------------------------------------------------------------- recovery
/** where each bytecode function's source is, and its constants recovered (design §4.2–4.4) */
export function recoverConstants(functions: Map<string, BytecodeFunction>, root: BytecodeFunction, parents: Map<string, string>, text: string): void {
  let source: Source;
  try {
    source = parseSource(text);
  } catch (e) {
    for (const f of functions.values()) markUnrecovered(f, `the source does not parse: ${(e as Error).message}`);
    return;
  }
  const located = new Map<string, SourceFunction | null>();
  const locate = (f: BytecodeFunction): SourceFunction | null => {
    if (located.has(f.address)) return located.get(f.address)!;
    let sf: SourceFunction | null = null;
    if (f === root) sf = source.root;
    else {
      const parent = functions.get(parents.get(f.address) ?? '');
      const p = parent ? locate(parent) : null;
      const positions = [...f.positions.values()];
      if (p && positions.length) {
        const fits = p.children.filter(c => positions.every(x => x >= c.start && x <= c.end));
        fits.sort((a, b) => a.end - a.start - (b.end - b.start));
        sf = fits[0] ?? null;
      }
    }
    located.set(f.address, sf);
    return sf;
  };
  for (const f of functions.values()) {
    const sf = locate(f);
    if (!sf) {
      markUnrecovered(f, 'its function was not found in the source');
      continue;
    }
    recoverLiterals(f, sf);
    recoverPrimitives(f, sf);
  }
}

/** leave every inexact constant inexact, saying why the source did not give it */
function markUnrecovered(f: BytecodeFunction, why: string): void {
  f.constants = f.constants.map(c => (c.kind === 'inexact' ? { ...c, what: `${c.what}; ${why}` } : c));
}

const LITERAL_BYTECODES = new Set(['CreateObjectLiteral', 'CreateArrayLiteral']);
const OBJECT_BOILERPLATE = /^<ObjectBoilerplateDescription\[(\d+)\]>$/;
const ARRAY_BOILERPLATE = /^<ArrayBoilerplateDescription (\w+), 0x[0-9a-f]+ <Fixed(?:Double)?Array\[(\d+)\]>>$/;
/** CreateObjectLiteral's and CreateArrayLiteral's flags: V8's AggregateLiteral::kIsShallow */
const SHALLOW = 1;

function recoverLiterals(f: BytecodeFunction, sf: SourceFunction): void {
  const instrs = f.instrs.filter(i => LITERAL_BYTECODES.has(i.name));
  if (!instrs.length) return;
  const refuse = (why: string): void => {
    for (const i of instrs) {
      const c = f.constants[i.operands[0]];
      if (c?.kind === 'inexact') f.constants[i.operands[0]] = { ...c, what: `${c.what}; ${why}` };
    }
  };
  let sites: LiteralSite[];
  try {
    sites = literalSites(sf);
  } catch (e) {
    return refuse(`the source's literals were not listed: ${(e as Error).message}`);
  }
  if (sites.length !== instrs.length) return refuse(`the source has ${sites.length} literals V8 makes with a boilerplate, the bytecode ${instrs.length}`);
  const recovered = new Map<number, Constant>();
  for (let k = 0; k < instrs.length; k++) {
    const i = instrs[k], s = sites[k];
    const c = f.constants[i.operands[0]];
    const at = `the literal at ${s.node.start} (@${i.offset})`;
    const want = i.name === 'CreateObjectLiteral' ? 'object' : 'array';
    if (s.kind !== want) return refuse(`${at}: an ${s.kind} literal in the source, ${i.name} in the bytecode`);
    const text = c?.kind === 'inexact' ? c.text : c?.kind === 'empty-object' ? '<ObjectBoilerplateDescription[0]>' : '';
    if (want === 'object') {
      const m = OBJECT_BOILERPLATE.exec(text);
      if (!m || Number(m[1]) !== 2 * s.shape.count) return refuse(`${at}: ${s.shape.count} properties in the boilerplate, V8 printed ${text || c?.kind}`);
    } else {
      const m = ARRAY_BOILERPLATE.exec(text);
      if (!m || Number(m[2]) !== s.shape.count || m[1] !== s.shape.elementsKind) return refuse(`${at}: ${s.shape.count} elements of kind ${s.shape.elementsKind}, V8 printed ${text || c?.kind}`);
    }
    if (((i.operands[2] & SHALLOW) !== 0) !== s.shape.shallow) return refuse(`${at}: ${s.shape.shallow ? 'shallow' : 'nested'} in the source, flags #${i.operands[2]} in the bytecode`);
    const pos = f.positions.get(i.offset);
    if (pos !== undefined && (pos < s.stmt || pos > s.node.start)) return refuse(`${at}: V8 printed the position ${pos}, outside ${s.stmt}…${s.node.start}`);
    recovered.set(i.operands[0], s.kind === 'object' ? { kind: 'object-literal', properties: (s.boilerplate as { properties: [string, LiteralValue][] }).properties } : { kind: 'array-literal', elements: (s.boilerplate as { elements: LiteralValue[] }).elements });
  }
  for (const [index, c] of recovered) f.constants[index] = c;
}

/** the numbers and strings a function's own code contains, as V8 holds them */
function primitivesOf(sf: SourceFunction): { numbers: number[]; strings: Set<string> } {
  const numbers: number[] = [];
  const strings = new Set<string>();
  for (const n of ownNodes(sf)) {
    const lit = v8Literal(n);
    if (lit && typeof lit.value === 'number') numbers.push(lit.value);
    if (lit && typeof lit.value === 'string') strings.add(lit.value);
    if (n.type === 'Identifier' || n.type === 'PrivateIdentifier') strings.add(n.name);
    if (n.type === 'TemplateElement') {
      if (n.value.cooked !== null && n.value.cooked !== undefined) strings.add(n.value.cooked);
      strings.add(n.value.raw);
    }
    if (n.type === 'Literal' && n.regex) strings.add(n.regex.pattern);
  }
  return { numbers, strings };
}

function recoverPrimitives(f: BytecodeFunction, sf: SourceFunction): void {
  let prims: ReturnType<typeof primitivesOf> | undefined;
  f.constants = f.constants.map(c => {
    if (c.kind !== 'inexact') return c;
    const num = /^<HeapNumber (.*)>$/.exec(c.text);
    const str = /^<String\[(\d+)\]: u?#/.test(c.text);
    if (!num && !str) return c;
    prims ??= primitivesOf(sf);
    if (num) {
      const values = [...new Set(prims.numbers.filter(x => heapNumberText(x) === num[1]).map(x => (Object.is(x, -0) ? '-0' : String(x))))];
      if (values.length === 1) return { kind: 'number', value: values[0] === '-0' ? -0 : Number(values[0]) };
      return { ...c, what: `${c.what}; ${values.length ? `the source has ${values.length} numbers V8 prints so: ${values.join(', ')}` : 'the source has no number V8 prints so'}` };
    }
    const values = [...prims.strings].filter(s => printsAs(s, c.text));
    if (values.length === 1) return { kind: 'string', value: values[0] };
    return { ...c, what: `${c.what}; ${values.length ? `the source has ${values.length} strings V8 prints so` : 'the source has no string V8 prints so'}` };
  });
}
