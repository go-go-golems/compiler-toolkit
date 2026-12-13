import type { LiteralValue } from './program.ts';

type Node = { type: string; start: number; end: number; [k: string]: any };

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
export const isSmi = (x: number): boolean => Number.isInteger(x) && x >= -0x80000000 && x <= 0x7fffffff && !Object.is(x, -0);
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
export function compileTime(n: Node | null): boolean {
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
