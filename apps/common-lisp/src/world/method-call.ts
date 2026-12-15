import { fault } from './faults.ts';
import { arity, select, validateKeys, type Generic, type Method } from './generic-dispatch.ts';
import type { Word } from './heap.ts';
import { unpack } from './list.ts';
import type { Machine } from './machine.ts';
import type { World } from './world.ts';

export type Result = Word[] | { fn: Word; args: Word[] };
export type Entry = (args: Word[]) => Result;
export type Plan = { generic: Generic; methods: Method[]; captures?: Word[] };
type Invocation = { plan: Plan; args: Word[]; method?: Method; next?: Entry | false };

/** Only a continuation surviving its enclosing method needs the saved
 * packet after return. A traced token owned by the lexical activation
 * keeps the method identities and arguments alive for precisely that time. */
export class MethodCalls {
  readonly world: World;
  readonly machine: Machine;
  private readonly invocations = new Map<Word, Invocation>();

  constructor(world: World, machine: Machine) {
    this.world = world;
    this.machine = machine;
    machine.define('CTK:METHOD-NEXT-P', 1, ([token]) => [this.invocations.get(token)!.next ? world.t : world.nil]);
    machine.install('CTK:METHOD-NEXT', ([token, supplied]) =>
      this.advance(this.invocations.get(token)!, unpack(world, supplied)));
  }

  context(token: Word) {
    return this.invocations.get(token) ?? fault('expected a method invocation');
  }

  private token(invocation: Invocation) {
    const { plan, args } = invocation, h = this.world.heap;
    const token = h.allocate('record', [plan.generic.fn, ...plan.methods.map(m => m.object),
      ...plan.captures ?? [], ...args]);
    this.invocations.set(token, invocation);
    h.attach(token, () => [], () => { this.invocations.delete(token); });
    return token;
  }

  effective(plan: Plan, fn: Word, args: Word[]): Result {
    return { fn, args: [this.token({ plan, args }), ...plan.methods.map(m => m.object)] };
  }

  private advance({ plan, method, args, next }: Invocation, replacement: Word[]): Result {
    const { generic: g, methods } = plan, w = this.world;
    if (!method || next === false) fault('CALL-NEXT-METHOD is unavailable in this method', 'CONTROL-ERROR');
    if (replacement.length) {
      arity(g, replacement);
      const current = select(w, g, replacement);
      if (current.methods.length !== methods.length || current.methods.some((m, i) => m !== methods[i]))
        fault('CALL-NEXT-METHOD would change the ordered applicable methods', 'ERROR');
      validateKeys(w, g, current, replacement);
      args = replacement;
    }
    if (next) return next(args);
    return { fn: w.cl('NO-NEXT-METHOD'), args: [g.fn, method.object, ...args] };
  }

  /** A redirect enters bytecode without recursive Machine.call. Auxiliary
   * methods explicitly disallow next, while an empty primary remainder
   * invokes the user's NO-NEXT-METHOD protocol. */
  enter(plan: Plan, method: Method, args: Word[], next?: Entry | false): Result {
    if (typeof method.body === 'function') return method.body(args);
    return { fn: method.body, args: [this.token({ plan, method, args, next }), ...args] };
  }

  resolve(value: Result) {
    return Array.isArray(value) ? value : this.machine.call(value.fn, value.args);
  }

  chain(plan: Plan, methods: Method[], args: Word[], last?: Entry, i = 0): Result {
    if (i === methods.length) return last!(args);
    return this.enter(plan, methods[i], args,
      i + 1 < methods.length ? next => this.chain(plan, methods, next, last, i + 1) : last);
  }

  standard(plan: Plan, args: Word[]): Result {
    const { methods } = plan, w = this.world;
    const around: Method[] = [], before: Method[] = [], after: Method[] = [], primary: Method[] = [];
    for (const method of methods) {
      const [q, ...more] = method.qualifiers;
      if (more.length) fault('too many qualifiers for standard method combination', 'ERROR');
      if (q === undefined) primary.push(method);
      else if (q === w.keyword('BEFORE')) before.push(method);
      else if (q === w.keyword('AFTER')) after.push(method);
      else if (q === w.keyword('AROUND')) around.push(method);
      else fault('invalid standard method qualifier', 'ERROR');
    }
    if (!primary.length) fault('no primary method', 'ERROR');
    after.reverse();
    return this.chain(plan, around, args, actual => w.heap.scope(keep => {
      // A BEFORE method may replace a later method and release its owner.
      if (before.length || after.length) methods.forEach(m => keep(m.object));
      for (const m of before) this.resolve(this.enter(plan, m, actual, false));
      const main = this.chain(plan, primary, actual);
      if (!after.length) return main;
      const packet = this.resolve(main);
      packet.forEach(keep);
      for (const m of after) this.resolve(this.enter(plan, m, actual, false));
      return packet;
    }));
  }
}
