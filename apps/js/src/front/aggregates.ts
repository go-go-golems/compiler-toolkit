import type { IteratorContext } from './iterator.ts';
import type { Constant, LiteralValue } from '../program.ts';
import { boilerplateOf, isProto, shapeOf, isSmi, v8Literal } from '../literals.ts';
import { Label } from './assembler.ts';
import { staticKey } from './scopes.ts';
import type { Node } from './syntax.ts';
import { isArrayIndex } from './syntax.ts';
import { getIterator, iteratorStep, jumpLoop } from './iterator.ts';
import type { FunctionGenerator } from './generate.ts';

export type AggregatesContext = IteratorContext & Pick<FunctionGenerator,
  | 'closure' | 'constant' | 'expr' | 'refuse' | 'temp' | 'toRegister'
>;

const anonymousFunction = (n: Node | null | undefined): boolean => !!n && ((n.type === 'FunctionExpression' && !n.id) || n.type === 'ArrowFunctionExpression');

// ---- literals
export function objectLiteral(g: AggregatesContext, n: Node): void {
  const props: Node[] = n.properties;
  const m = g.mark();
  const obj = g.temp();
  if (props.length === 0) {
    g.emit('CreateEmptyObjectLiteral');
    g.emit('Star', obj);
    g.reset(m + 1);
  } else {
    for (const p of props) if (isProto(p) && v8Literal(p.value)?.value !== null) g.refuse('__proto__ in an object literal', p);
    const shape = shapeOf(n);
    const bp = boilerplateOf(n) as LiteralValue & { kind: 'object' };
    checkBigInt(g, bp, n);
    const c: Constant = bp.properties.length ? { kind: 'object-literal', properties: bp.properties } : { kind: 'empty-object' };
    g.emit('CreateObjectLiteral', g.asm.constant(c), g.slot(), (shape.nullProto ? 16 : 0) | (shape.shallow ? 1 : 0));
    g.emit('Star', obj);
  }
  // the properties in the boilerplate whose values are stored after it, and its accessors (merged by key)
  let i = 0;
  const accessors = new Map<string, { get: Node | null; set: Node | null }>();
  for (; i < props.length; i++) {
    const p = props[i];
    if (p.type === 'SpreadElement' || p.computed) break;
    if (isProto(p)) continue;
    const key = staticKey(p)!;
    if (p.kind === 'get' || p.kind === 'set') {
      const e = accessors.get(key) ?? { get: null, set: null };
      e[p.kind as 'get' | 'set'] = p.value;
      accessors.set(key, e);
      continue;
    }
    if (p.kind === 'init' && !p.method && (v8Literal(p.value) || ((p.value.type === 'ObjectExpression' || p.value.type === 'ArrayExpression') && shapeOf(p.value).simple))) continue;
    const mm = g.mark();
    if (isArrayIndex(key)) {
      const k = g.temp();
      g.constant(Number(key), p);
      g.emit('Star', k);
      g.expr(p.value);
      g.emit('DefineKeyedOwnProperty', obj, k, 0, g.slot());
    } else {
      g.expr(p.value);
      g.emit('DefineNamedOwnProperty', obj, g.str(key), g.slot());
    }
    g.reset(mm);
  }
  for (const [key, e] of accessors) defineAccessor(g, obj, () => keyConstant(g, key, n), e.get, e.set);
  // after the first computed key or spread: each property defined in order
  for (; i < props.length; i++) {
    const p = props[i];
    const mm = g.mark();
    if (p.type === 'SpreadElement') {
      const [t, src] = g.temps(2);
      g.emit('Mov', obj, t);
      g.expr(p.argument);
      g.emit('Star', src);
      g.asm.emitRuntime('InvokeIntrinsic', '_CopyDataProperties', t, 2);
    } else if (isProto(p)) {
      g.refuse('__proto__ in an object literal', p);
    } else {
      const loadKey = (): void => {
        if (p.computed) {
          g.expr(p.key);
          g.emit('ToName');
        } else keyConstant(g, staticKey(p)!, p);
      };
      if (p.kind === 'get' || p.kind === 'set') defineAccessor(g, obj, loadKey, p.kind === 'get' ? p.value : null, p.kind === 'set' ? p.value : null);
      else {
        const k = g.temp();
        loadKey();
        g.emit('Star', k);
        g.expr(p.value);
        g.emit('DefineKeyedOwnPropertyInLiteral', obj, k, p.computed && anonymousFunction(p.value) ? 1 : 0, g.slot());
      }
    }
    g.reset(mm);
  }
  g.emit('Ldar', obj);
  g.reset(m);
}

function keyConstant(g: AggregatesContext, key: string, n: Node): void {
  if (isArrayIndex(key) && isSmi(Number(key))) g.constant(Number(key), n);
  else g.emit('LdaConstant', g.str(key));
}

function defineAccessor(g: AggregatesContext, obj: number, loadKey: () => void, get: Node | null, set: Node | null): void {
  const m = g.mark();
  const [o, k, getter, setter, attrs] = g.temps(5);
  g.emit('Mov', obj, o);
  loadKey();
  g.emit('Star', k);
  if (get) g.closure(get);
  else g.emit('LdaNull');
  g.emit('Star', getter);
  if (set) g.closure(set);
  else g.emit('LdaNull');
  g.emit('Star', setter);
  g.emit('LdaZero');
  g.emit('Star', attrs);
  g.asm.emitRuntime('CallRuntime', 'DefineAccessorPropertyUnchecked', o, 5);
  g.reset(m);
}

function checkBigInt(g: AggregatesContext, v: LiteralValue, n: Node): void {
  if (v.kind === 'value' && typeof v.value === 'bigint') g.refuse('a BigInt literal', n);
  if (v.kind === 'object') v.properties.forEach(([, x]) => checkBigInt(g, x, n));
  if (v.kind === 'array') v.elements.forEach(x => checkBigInt(g, x, n));
}

export function arrayLiteral(g: AggregatesContext, n: Node): void {
  const els: (Node | null)[] = n.elements;
  if (els.length === 0) return g.emit('CreateEmptyArrayLiteral', g.slot());
  arrayFrom(g, els);
}

/** an array of the elements (holes and spreads included) into the accumulator */
export function arrayFrom(g: AggregatesContext, els: (Node | null)[]): void {
  // `[...x]`: V8's CreateArrayFromIterable
  if (els.length === 1 && els[0]?.type === 'SpreadElement') {
    g.expr(els[0].argument);
    return g.emit('CreateArrayFromIterable');
  }
  const m = g.mark();
  const [arr, index] = g.temps(2);
  const fake = { type: 'ArrayExpression', start: 0, end: 0, elements: els } as Node;
  const shape = shapeOf(fake);
  if (shape.count === 0) g.emit('CreateEmptyArrayLiteral', g.slot());
  else {
    const bp = boilerplateOf(fake) as LiteralValue & { kind: 'array' };
    checkBigInt(g, bp, els.find(e => e) ?? fake);
    g.emit('CreateArrayLiteral', g.asm.constant({ kind: 'array-literal', elements: bp.elements }), g.slot(), shape.shallow ? 1 : 0);
  }
  g.emit('Star', arr);
  for (let i = 0; i < shape.count; i++) {
    const e = els[i];
    if (!e || v8Literal(e) || ((e.type === 'ObjectExpression' || e.type === 'ArrayExpression') && shapeOf(e).simple)) continue;
    g.constant(i, e);
    g.emit('Star', index);
    g.expr(e);
    g.emit('StaInArrayLiteral', arr, index, g.slot());
  }
  if (shape.count < els.length) {
    g.constant(shape.count, fake);
    g.emit('Star', index);
    for (let i = shape.count; i < els.length; i++) {
      const e = els[i];
      if (e?.type === 'SpreadElement') {
        const mm = g.mark();
        const src = g.toRegister(e.argument);
        const [iter, next] = getIterator(g, src);
        const result = g.temp();
        const header = new Label();
        const done = new Label();
        g.loopDepth++;
        g.bind(header);
        iteratorStep(g, iter, next, result);
        g.emit('JumpIfToBooleanTrue', done);
        g.emit('GetNamedProperty', result, g.str('value'), g.slot());
        g.emit('StaInArrayLiteral', arr, index, g.slot());
        g.emit('Ldar', index);
        g.emit('Inc', g.slot());
        g.emit('Star', index);
        jumpLoop(g, header);
        g.loopDepth--;
        g.bind(done);
        g.reset(mm);
        continue;
      }
      if (e) {
        g.expr(e);
        g.emit('StaInArrayLiteral', arr, index, g.slot());
      }
      g.emit('Ldar', index);
      g.emit('Inc', g.slot());
      g.emit('Star', index);
    }
    if (els[els.length - 1] === null) {
      g.emit('Ldar', index);
      g.emit('SetNamedProperty', arr, g.str('length'), g.slot());
    }
  }
  g.emit('Ldar', arr);
  g.reset(m);
}
