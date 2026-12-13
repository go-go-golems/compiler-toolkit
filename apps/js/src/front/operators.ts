import type { BindingsContext } from './bindings.ts';
import type { AggregatesContext } from './aggregates.ts';
import { isSmi, v8Literal } from '../literals.ts';
import { Label, RUNTIME_IDS, reg } from './assembler.ts';
import type { Node } from './syntax.ts';
import { NATIVE_PREFIX, BINARY } from './syntax.ts';
import { arrayFrom } from './aggregates.ts';
import { loadIdentifier } from './bindings.ts';
import type { FunctionGenerator } from './generate.ts';

type Context = BindingsContext & AggregatesContext & Pick<FunctionGenerator,
  | 'accBoolean' | 'effect' | 'namedKey' | 'nullish'
>;

const COMPARE: Record<string, [string, boolean]> = { '<': ['TestLessThan', false], '>': ['TestGreaterThan', false], '<=': ['TestLessThanOrEqual', false], '>=': ['TestGreaterThanOrEqual', false], '==': ['TestEqual', false], '!=': ['TestEqual', true], '===': ['TestEqualStrict', false], '!==': ['TestEqualStrict', true], instanceof: ['TestInstanceOf', false], in: ['TestIn', false] };

export function template(g: Context, n: Node): void {
  const m = g.mark();
  const acc = g.temp();
  let have = false;
  const add = (): void => {
    if (have) g.emit('Add', acc, g.slot());
    have = true;
  };
  n.quasis.forEach((q: Node, i: number) => {
    const text = q.value.cooked as string | null;
    if (text === null) g.refuse('a template with an invalid escape', q);
    if (text !== '' || (i === 0 && n.expressions.length === 0)) {
      if (have) g.emit('Star', acc);
      g.emit('LdaConstant', g.str(text));
      add();
    }
    const e = n.expressions[i];
    if (!e) return;
    if (have) g.emit('Star', acc);
    g.expr(e);
    g.emit('ToString');
    add();
  });
  g.reset(m);
}

export function unary(g: Context, n: Node): void {
  const op = n.operator;
  if (op === 'typeof') {
    if (n.argument.type === 'Identifier') loadIdentifier(g, n.argument, true);
    else g.expr(n.argument);
    return g.emit('TypeOf');
  }
  if (op === 'delete') return deleteExpr(g, n);
  if (op === 'void') {
    g.effect(n.argument);
    return g.emit('LdaUndefined');
  }
  if (op === '!') {
    g.expr(n.argument);
    return g.emit(g.accBoolean ? 'LogicalNot' : 'ToBooleanLogicalNot');
  }
  g.expr(n.argument);
  if (op === '-') return g.emit('Negate', g.slot());
  if (op === '+') return g.emit('ToNumber', g.slot());
  if (op === '~') return g.emit('BitwiseNot', g.slot());
  g.refuse(`the operator ${op}`, n);
}

function deleteExpr(g: Context, n: Node): void {
  const t = n.argument;
  if (t.type === 'ChainExpression') return g.refuse('delete of an optional chain', n);
  if (t.type === 'MemberExpression') {
    if (t.object.type === 'Super') return g.refuse('super', t);
    const m = g.mark();
    const o = g.toRegister(t.object);
    if (t.computed) g.expr(t.property);
    else g.emit('LdaConstant', g.str(t.property.name));
    g.emit(g.fn.strict ? 'DeletePropertyStrict' : 'DeletePropertySloppy', o);
    g.reset(m);
    return;
  }
  if (t.type === 'Identifier') {
    if (g.a.refs.get(t) === null) return g.refuse('delete of an unqualified global name', n);
    return g.emit('LdaFalse');
  }
  g.effect(t);
  g.emit('LdaTrue');
}

export function binary(g: Context, n: Node): void {
  if (n.left.type === 'PrivateIdentifier') return g.refuse('#x in', n);
  const cmp = COMPARE[n.operator];
  const m = g.mark();
  if (cmp) {
    const l = g.toRegister(n.left);
    g.expr(n.right);
    g.asm.position(n.start);
    g.emit(cmp[0], l, g.slot());
    if (cmp[1]) g.emit('LogicalNot');
    g.reset(m);
    return;
  }
  const op = BINARY[n.operator];
  if (!op) return g.refuse(`the operator ${n.operator}`, n);
  const right = v8Literal(n.right);
  if (right && typeof right.value === 'number' && isSmi(right.value)) {
    g.expr(n.left);
    g.emit(`${op}Smi`, right.value, g.slot());
    return;
  }
  const l = g.toRegister(n.left);
  g.expr(n.right);
  g.emit(op, l, g.slot());
  g.reset(m);
}

export function logical(g: Context, n: Node): void {
  const end = new Label();
  if (n.operator === '??') {
    const rhs = new Label();
    g.expr(n.left);
    g.emit('JumpIfUndefinedOrNull', rhs);
    g.emit('Jump', end);
    g.bind(rhs);
    g.expr(n.right);
    return g.bind(end);
  }
  g.expr(n.left);
  if (n.operator === '&&') g.emit(g.accBoolean ? 'JumpIfFalse' : 'JumpIfToBooleanFalse', end);
  else g.emit(g.accBoolean ? 'JumpIfTrue' : 'JumpIfToBooleanTrue', end);
  g.expr(n.right);
  g.bind(end);
}

// ---- property access
/** a member expression's object into a register; `?.` jumps to the chain's end when it is undefined or null */
function object(g: Context, n: Node): number {
  if (n.object.type === 'Super') g.refuse('super', n);
  const o = g.toRegister(n.object);
  if (n.optional) g.emit('JumpIfUndefinedOrNull', g.nullish!);
  return o;
}

/** a property of the object in register `o`, by the member expression's key */
function loadProperty(g: Context, n: Node, o: number): void {
  const name = g.namedKey(n);
  g.asm.position(n.property.start);
  if (name !== null) return g.emit('GetNamedProperty', o, g.str(name), g.slot());
  g.expr(n.property);
  g.emit('GetKeyedProperty', o, g.slot());
}

export function member(g: Context, n: Node): void {
  const m = g.mark();
  const o = object(g, n);
  loadProperty(g, n, o);
  g.reset(m);
}

// ---- calls
/** the arguments into consecutive registers (after `first` ones already allocated); a spread argument anywhere but
 * last is gathered with the others into one array: [registers, whether the last is spread] */
function args(g: Context, list: Node[], into: number[]): boolean {
  const spreadAt = list.findIndex(x => x.type === 'SpreadElement');
  if (spreadAt >= 0 && spreadAt < list.length - 1) {
    const r = g.temp();
    into.push(r);
    arrayFrom(g, list);
    g.emit('Star', r);
    return true;
  }
  const regs = g.temps(list.length);
  into.push(...regs);
  list.forEach((x, i) => {
    g.expr(x.type === 'SpreadElement' ? x.argument : x);
    g.emit('Star', regs[i]);
  });
  return spreadAt >= 0 && spreadAt === list.length - 1;
}

export function call(g: Context, n: Node): void {
  const callee = n.callee;
  if (callee.type === 'Super') return g.refuse('super()', n);
  if (callee.type === 'Identifier' && callee.name === 'eval' && g.a.refs.get(callee) === null) return g.refuse('a direct eval', n);
  if (callee.type === 'Identifier' && callee.name.startsWith(NATIVE_PREFIX) && g.a.refs.get(callee) === null) return runtimeCall(g, callee.name.slice(NATIVE_PREFIX.length), n);
  const m = g.mark();
  const fnReg = g.temp();
  const list: number[] = [];
  let spread: boolean;
  if (callee.type === 'MemberExpression') {
    const recv = g.temp();
    list.push(recv);
    if (callee.object.type === 'Super') return g.refuse('super', callee);
    g.expr(callee.object);
    g.emit('Star', recv);
    if (callee.optional) g.emit('JumpIfUndefinedOrNull', g.nullish!);
    loadProperty(g, callee, recv);
    g.emit('Star', fnReg);
    if (n.optional) g.emit('JumpIfUndefinedOrNull', g.nullish!);
    spread = args(g, n.arguments, list);
  } else {
    g.expr(callee);
    g.emit('Star', fnReg);
    if (n.optional) g.emit('JumpIfUndefinedOrNull', g.nullish!);
    if (n.arguments.some((x: Node) => x.type === 'SpreadElement')) {
      const recv = g.temp();
      list.push(recv);
      g.emit('LdaUndefined');
      g.emit('Star', recv);
    }
    spread = args(g, n.arguments, list);
  }
  g.asm.position(n.start);
  const slot = g.slot();
  const receiverInList = callee.type === 'MemberExpression' || spread;
  if (spread) g.emit('CallWithSpread', fnReg, list[0], list.length, slot);
  else if (receiverInList) {
    const k = list.length - 1;
    if (k <= 2) g.emit(`CallProperty${k}`, fnReg, ...list, slot);
    else g.emit('CallProperty', fnReg, list[0], list.length, slot);
  } else {
    const k = list.length;
    if (k <= 2) g.emit(`CallUndefinedReceiver${k}`, fnReg, ...list, slot);
    else g.emit('CallUndefinedReceiver', fnReg, list[0], list.length, slot);
  }
  g.reset(m);
}

/** `%Name(args)`: V8's CallRuntime */
function runtimeCall(g: Context, name: string, n: Node): void {
  if (!(name in RUNTIME_IDS)) return g.refuse(`the runtime function %${name}`, n);
  const m = g.mark();
  const list: number[] = [];
  if (args(g, n.arguments, list)) return g.refuse('a spread argument of a runtime function', n);
  g.asm.emitRuntime('CallRuntime', name, list[0] ?? reg(g.mark()), list.length);
  g.reset(m);
}

export function construct(g: Context, n: Node): void {
  const m = g.mark();
  const ctor = g.toRegister(n.callee);
  const list: number[] = [];
  const spread = args(g, n.arguments, list);
  g.emit('Ldar', ctor);
  g.asm.position(n.start);
  g.emit(spread ? 'ConstructWithSpread' : 'Construct', ctor, list[0] ?? reg(g.mark()), list.length, g.slot());
  g.reset(m);
}
