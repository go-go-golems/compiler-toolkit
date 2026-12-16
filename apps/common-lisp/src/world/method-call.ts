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
    machine.define('CTK:METHOD-NEXT-P', 1, ([token]) => [this.context(token).next ? world.t : world.nil]);
    machine.install('CTK:METHOD-NEXT', ([token, supplied]) =>
      this.advance(this.context(token), unpack(world, supplied)));
  }

  context(token: Word) {
    return this.invocations.get(token) ?? fault('expected a method invocation');
  }

  token(invocation: Invocation) {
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
    // A generated slot accessor is a named host binder. It takes the
    // visible arguments only and cannot capture CALL-NEXT-METHOD.
    if (method.direct) return { fn: method.body, args };
    return { fn: method.body, args: [this.token({ plan, method, args, next }), ...args] };
  }

  chain(plan: Plan, methods: Method[], args: Word[], last?: Entry, i = 0): Result {
    if (i === methods.length) return last!(args);
    return this.enter(plan, methods[i], args,
      i + 1 < methods.length ? next => this.chain(plan, methods, next, last, i + 1) : last);
  }
}
