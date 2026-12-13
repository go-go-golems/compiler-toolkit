import type { ControlContext } from './control.ts';
import type { IteratorContext } from './iterator.ts';
import { isSmi, v8Literal } from '../literals.ts';
import { Label } from './assembler.ts';
import { staticKey } from './scopes.ts';
import type { Node } from './syntax.ts';
import { BINARY, isArrayIndex } from './syntax.ts';
import { loadIdentifier, storeIdentifier } from './bindings.ts';
import { tryFinally } from './control.ts';
import { closeIterator, getIterator, iteratorStep, jumpLoop } from './iterator.ts';
import type { FunctionGenerator } from './generate.ts';

type Context = ControlContext & IteratorContext & Pick<FunctionGenerator,
  | 'constant' | 'namedKey' | 'toRegister'
>;

// ---- assignment
/** a reference to a member expression: its object (and key) in registers */
/** `toName`: the key converted once (a compound assignment or update reads and writes with it) */
export function memberRef(g: Context, t: Node, toName = false): { obj: number; key: number | null; name: string | null } {
  if (t.object.type === 'Super') g.refuse('super', t);
  const obj = g.toRegister(t.object);
  const name = g.namedKey(t);
  if (name !== null) return { obj, key: null, name };
  const key = g.temp();
  g.expr(t.property);
  if (toName) {
    // the base is checked first (a TypeError for undefined or null, before the key is converted), then the key is
    // converted once for the read and the write
    const m = g.mark();
    const check = g.temp();
    g.emit('Star', key);
    g.emit('Ldar', obj);
    g.emit('ToObject', check);
    g.emit('Ldar', key);
    g.emit('ToName');
    g.reset(m);
  }
  g.emit('Star', key);
  return { obj, key, name: null };
}

function loadRef(g: Context, r: { obj: number; key: number | null; name: string | null }): void {
  if (r.name !== null) return g.emit('GetNamedProperty', r.obj, g.str(r.name), g.slot());
  g.emit('Ldar', r.key!);
  g.emit('GetKeyedProperty', r.obj, g.slot());
}

/** the accumulator into the reference; kept in the accumulator when `keep` */
export function storeRef(g: Context, r: { obj: number; key: number | null; name: string | null }, keep: boolean): void {
  const m = g.mark();
  const t = keep ? g.temp() : 0;
  if (keep) g.emit('Star', t);
  if (r.name !== null) g.emit('SetNamedProperty', r.obj, g.str(r.name), g.slot());
  else g.emit('SetKeyedProperty', r.obj, r.key!, g.slot());
  if (keep) g.emit('Ldar', t);
  g.reset(m);
}

export function assignment(g: Context, n: Node, keep: boolean): void {
  const t = n.left;
  const op = n.operator as string;
  const m = g.mark();
  if (op === '=') {
    if (t.type === 'Identifier') {
      g.expr(n.right);
      storeIdentifier(g, t, false);
    } else if (t.type === 'MemberExpression') {
      const r = memberRef(g, t);
      g.expr(n.right);
      g.asm.position(n.start);
      storeRef(g, r, keep);
    } else {
      const v = g.temp();
      g.expr(n.right);
      g.emit('Star', v);
      g.assign(t, 'assign');
      g.emit('Ldar', v);
    }
    g.reset(m);
    return;
  }
  const r = t.type === 'MemberExpression' ? memberRef(g, t, true) : null;
  const load = (): void => (r ? loadRef(g, r) : loadIdentifier(g, t));
  const store = (): void => (r ? storeRef(g, r, keep) : storeIdentifier(g, t, false));
  if (op === '&&=' || op === '||=' || op === '??=') {
    const end = new Label();
    load();
    if (op === '??=') {
      const rhs = new Label();
      g.emit('JumpIfUndefinedOrNull', rhs);
      g.emit('Jump', end);
      g.bind(rhs);
    } else g.emit(op === '&&=' ? 'JumpIfToBooleanFalse' : 'JumpIfToBooleanTrue', end);
    g.expr(n.right);
    store();
    g.bind(end);
    g.reset(m);
    return;
  }
  const bin = BINARY[op.slice(0, -1)];
  if (!bin) return g.refuse(`the operator ${op}`, n);
  load();
  const right = v8Literal(n.right);
  if (right && typeof right.value === 'number' && isSmi(right.value)) g.emit(`${bin}Smi`, right.value, g.slot());
  else {
    const old = g.temp();
    g.emit('Star', old);
    g.expr(n.right);
    g.emit(bin, old, g.slot());
  }
  store();
  g.reset(m);
}

export function update(g: Context, n: Node, keep: boolean): void {
  const t = n.argument;
  const m = g.mark();
  const r = t.type === 'MemberExpression' ? memberRef(g, t, true) : null;
  if (r) loadRef(g, r);
  else loadIdentifier(g, t);
  const post = !n.prefix && keep;
  const old = post ? g.temp() : 0;
  if (post) {
    g.emit('ToNumeric', g.slot());
    g.emit('Star', old);
  }
  g.emit(n.operator === '++' ? 'Inc' : 'Dec', g.slot());
  if (r) storeRef(g, r, keep && !post);
  else storeIdentifier(g, t, false);
  if (post) g.emit('Ldar', old);
  g.reset(m);
}

/** A target's reference evaluated now, before the value it gets (ECMAScript evaluates a destructuring assignment's
 * target, `[o.p] = …`, before it steps the iterator or reads the property): what stores the accumulator into it */
function prepare(g: Context, t: Node, mode: 'init' | 'var' | 'assign'): () => void {
  if (t.type === 'MemberExpression') {
    const r = memberRef(g, t);
    return () => storeRef(g, r, true);
  }
  if (t.type === 'AssignmentPattern' && t.left.type === 'MemberExpression') {
    const r = memberRef(g, t.left);
    return () => {
      const have = new Label();
      g.emit('JumpIfNotUndefined', have);
      g.expr(t.right);
      g.bind(have);
      storeRef(g, r, true);
    };
  }
  return () => g.assign(t, mode);
}

export function objectPattern(g: Context, t: Node, mode: 'init' | 'var' | 'assign'): void {
  const m = g.mark();
  const value = g.temp();
  g.emit('Star', value);
  const bad = new Label();
  const ok = new Label();
  g.emit('JumpIfUndefinedOrNull', bad);
  g.emit('Jump', ok);
  g.bind(bad);
  g.asm.emitRuntime('CallRuntime', 'ThrowPatternAssignmentNonCoercible', value, 1);
  g.bind(ok);
  const rest = t.properties.some((p: Node) => p.type === 'RestElement');
  const keys: number[] = [];
  for (const p of t.properties) {
    const mm = g.mark();
    if (p.type === 'RestElement') {
      const list = g.temps(1 + keys.length);
      g.emit('Mov', value, list[0]);
      keys.forEach((k, i) => g.emit('Mov', k, list[i + 1]));
      g.asm.emitRuntime('InvokeIntrinsic', '_CopyDataPropertiesWithExcludedPropertiesOnStack', list[0], list.length);
      g.assign(p.argument, mode);
      g.reset(mm);
      continue;
    }
    const name = staticKey(p);
    let store: (() => void) | null = null;
    if (name !== null && !isArrayIndex(name)) {
      store = prepare(g, p.value, mode);
      if (rest) {
        const k = g.temp();
        keys.push(k);
        g.emit('LdaConstant', g.str(name));
        g.emit('Star', k);
      }
      g.emit('GetNamedProperty', value, g.str(name), g.slot());
    } else {
      const k = g.temp();
      if (name !== null) g.constant(Number(name), p);
      else {
        g.expr(p.key);
        g.emit('ToName');
      }
      g.emit('Star', k);
      if (rest) keys.push(k);
      store = prepare(g, p.value, mode);
      g.emit('Ldar', k);
      g.emit('GetKeyedProperty', value, g.slot());
    }
    store();
    // the excluded keys stay allocated for the rest
    if (!rest) g.reset(mm);
  }
  g.emit('Ldar', value);
  g.reset(m);
}

export function arrayPattern(g: Context, t: Node, mode: 'init' | 'var' | 'assign'): void {
  const m = g.mark();
  const value = g.temp();
  g.emit('Star', value);
  const [iter, next] = getIterator(g, value);
  const [done, result] = g.temps(2);
  g.emit('LdaFalse');
  g.emit('Star', done);
  tryFinally(g,
    () => {
      for (const e of t.elements as (Node | null)[]) {
        if (e?.type === 'RestElement') {
          const mm = g.mark();
          const store = prepare(g, e.argument, mode);
          const [arr, index] = g.temps(2);
          g.emit('CreateEmptyArrayLiteral', g.slot());
          g.emit('Star', arr);
          g.emit('LdaZero');
          g.emit('Star', index);
          const header = new Label();
          const end = new Label();
          g.loopDepth++;
          g.bind(header);
          g.emit('Ldar', done);
          g.emit('JumpIfToBooleanTrue', end);
          g.emit('LdaTrue');
          g.emit('Star', done);
          iteratorStep(g, iter, next, result);
          g.emit('JumpIfToBooleanTrue', end);
          g.emit('GetNamedProperty', result, g.str('value'), g.slot());
          g.emit('StaInArrayLiteral', arr, index, g.slot());
          g.emit('Ldar', index);
          g.emit('Inc', g.slot());
          g.emit('Star', index);
          g.emit('LdaFalse');
          g.emit('Star', done);
          jumpLoop(g, header);
          g.loopDepth--;
          g.bind(end);
          g.emit('LdaTrue');
          g.emit('Star', done);
          g.emit('Ldar', arr);
          store();
          g.reset(mm);
          continue;
        }
        const undef = new Label();
        const have = new Label();
        const mm = g.mark();
        const store = e === null ? null : prepare(g, e, mode);
        g.emit('Ldar', done);
        g.emit('JumpIfToBooleanTrue', undef);
        g.emit('LdaTrue');
        g.emit('Star', done);
        iteratorStep(g, iter, next, result);
        g.emit('JumpIfToBooleanTrue', undef);
        if (e === null) {
          g.emit('LdaFalse');
          g.emit('Star', done);
          g.bind(undef);
          continue;
        }
        g.emit('GetNamedProperty', result, g.str('value'), g.slot());
        g.emit('Star', result);
        g.emit('LdaFalse');
        g.emit('Star', done);
        g.emit('Ldar', result);
        g.emit('Jump', have);
        g.bind(undef);
        g.emit('LdaUndefined');
        g.bind(have);
        store!();
        g.reset(mm);
      }
    },
    token => closeIterator(g, iter, done, token),
  );
  g.emit('Ldar', value);
  g.reset(m);
}
