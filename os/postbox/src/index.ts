import { policy } from '@go-go-golems/ctk-pulse/kernel';
import { parse } from './declaration.ts';
import type { Method } from './declaration.ts';
import { encode, reader } from './wire.ts';
import type { Value } from './wire.ts';

export type { Payload, Result, Method } from './declaration.ts';
export type { Value } from './wire.ts';
type Reply = Value | void;
type Handlers = Record<string, (...args: Value[]) => Reply | Promise<Reply>>;
type Exchange = (request: Uint8Array) => Uint8Array | Promise<Uint8Array>;
type State = 'Open' | 'Waiting' | 'Closed' | 'Stopped';
type Transition = { method: string; tag: number; state: State };

// A symbol leaves every legal method name available to the author.
export const inspect = Symbol('Postbox session');
export const help = 'service Name { method(arg: U32, data: Bytes) -> U64 close() -> Closed }. Unit is an empty nonterminal reply.';

function session() {
  let state: State = 'Open';
  const trace: Transition[] = [];
  function move({ name: method, tag }: Method, next: State) {
    state = next;
    trace.push({ method, tag, state });
    if (trace.length > policy.history) trace.shift();
  }
  return {
    snapshot: () => ({ state, trace: trace.map(row => ({ ...row })) }),
    ready() { if (state !== 'Open') throw Error('Session is ' + state); },
    async enter<T>(method: Method, work: () => Promise<T>) {
      move(method, 'Waiting');
      try {
        const reply = await work();
        move(method, method.next);
        return reply;
      } catch (e) {
        // The other party may already have performed the operation.
        move(method, 'Stopped');
        throw e;
      }
    },
  };
}

export function compile(source: string) {
  const { name, methods } = parse(source);
  const byName = new Map(methods.map(m => [m.name, m]));
  return {
    name,
    describe: () => structuredClone(methods),
    diagram: () => methods.map(m => `Open -- ${m.name} / ${m.result} --> ${m.next}`).join('\n'),
    check(sequence: readonly string[]) {
      let state: Method['next'] = 'Open';
      for (const step of sequence) {
        if (state === 'Closed') throw Error('Call after close: ' + step);
        const method = byName.get(step);
        if (!method) throw Error('Unknown method ' + step);
        state = method.next;
      }
      return state;
    },
    client(exchange: Exchange) {
      const s = session();
      const calls: Record<string, (...args: Value[]) => Promise<Reply>> = Object.create(null);
      for (const method of methods) {
        calls[method.name] = async (...args) => {
          s.ready();
          const frame = encode(method.tag, method.params.map(p => p.type), args);
          return s.enter(method, async () => {
            const reply = reader(await exchange(frame));
            if (reply.tag !== method.tag) throw Error('Mismatched reply tag');
            const value = reply.read(method.result);
            reply.finish();
            return value;
          });
        };
      }
      return Object.assign(calls, { [inspect]: s.snapshot });
    },
    server(handlers: Handlers) {
      const s = session();
      const dispatch = methods.map(m => {
        if (!Object.hasOwn(handlers, m.name) || typeof handlers[m.name] !== 'function')
          throw Error('Missing handler ' + m.name);
        return handlers[m.name];
      });
      async function serve(frame: Uint8Array) {
        s.ready();
        const request = reader(frame);
        const method = methods[request.tag - 1];
        if (!method) throw Error('Unknown request tag ' + request.tag);
        const args = method.params.map(p => request.read(p.type) as Value);
        request.finish();
        return s.enter(method, async () => {
          const result = await dispatch[method.tag - 1](...args);
          return encode(method.tag, [method.result], [result]);
        });
      }
      return Object.assign(serve, { [inspect]: s.snapshot });
    },
  };
}
