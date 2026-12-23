import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import { mid } from '@go-go-golems/ctk-mid';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { instantiateWeb } from '@go-go-golems/ctk-run/web';
import { Kernel, policy } from '@go-go-golems/ctk-pulse/kernel';

const word = (x: unknown): x is number => typeof x === 'number' && x === (x >>> 0);
const operations = new Map([
  ['<', 'i32.lt_u'], ['<=', 'i32.le_u'], ['==', 'i32.eq'], ['and', 'i32.and'], ['or', 'i32.or'],
] as const);
export const help = 'Operands: cost remaining U32. Compare words with < <= ==. Combine predicates with and or. Example: cost remaining <=';

/** Check the stack language while building one closed, straight-line Mid function. */
export function compilePolicy(source: string) {
  if (source.length > policy.wire || new TextEncoder().encode(source).length > policy.wire)
    throw Error('Policy exceeds the workstation wire budget');
  const tokens = source.trim().split(/\s+/);
  if (tokens.length > policy.work) throw Error('Policy exceeds the workstation work budget');
  const m = mid.program();
  const fn = m.declare('accept', ['i32', 'i32'], ['i32']);
  m.define(fn, (b, cost, remaining) => {
    const stack: { value: AnyValue; predicate: boolean }[] = [];
    for (const token of tokens) {
      if (token === 'cost' || token === 'remaining') {
        stack.push({ value: token === 'cost' ? cost : remaining, predicate: false });
      } else if (/^[0-9]+$/.test(token) && word(Number(token))) {
        stack.push({ value: b['i32.const'](Number(token) | 0), predicate: false });
      } else {
        const op = operations.get(token as Parameters<typeof operations.get>[0]);
        if (!op) throw Error(`Unknown policy token "${token}"`);
        const right = stack.pop(), left = stack.pop();
        const predicate = token === 'and' || token === 'or';
        if (left?.predicate !== predicate || right?.predicate !== predicate)
          throw Error(`${token} needs two ${predicate ? 'predicates' : 'words'}`);
        stack.push({ value: b[op](left.value, right.value), predicate: true });
      }
    }
    if (stack.length !== 1 || !stack[0].predicate) throw Error('Policy must yield one predicate');
    b.ret(stack[0].value);
  });
  m.exportFunction('accept', fn);
  const binary = wasmBinary(m.finish());
  const accept = instantiateWeb(binary).exports.accept as (a: number, b: number) => number;
  return { source, tokens: tokens.length, bytes: binary.length,
    test: (cost: number, remaining: number) => accept(cost, remaining) === 1 };
}

export function garden(capacity: number) {
  if (!word(capacity)) throw Error('Expected a U32 capacity');
  const kernel = new Kernel();
  let remaining = capacity;
  let active = { version: 0, ...compilePolicy('0 0 <') };
  function describe() {
    const { source, tokens, bytes, version } = active;
    return { source, tokens, bytes, version };
  }
  function decide(cost: number, spend: boolean) {
    const accepted = active.test(cost, remaining);
    const allowed = cost <= remaining && accepted;
    const before = remaining;
    if (spend && allowed) remaining -= cost;
    return { version: active.version, cost, before, accepted, allowed, remaining, spend };
  }
  const history: ReturnType<typeof decide>[] = [];
  const operation = (spend: boolean) => ({
    check: word, run(cost: number) {
      const row = decide(cost, spend);
      history.push(row);
      if (history.length > policy.history) history.shift();
      return { ...row };
    },
  });
  kernel.endpoint('quota', {
    install: { check: x => typeof x === 'string', run(source: string) {
      const next = compilePolicy(source);
      active = { version: active.version + 1, ...next };
      return describe();
    } },
    check: operation(false), spend: operation(true),
  });
  const admin = kernel.grant(kernel.owner('admin'), 'admin', 'quota', ['install']);
  const client = kernel.grant(kernel.owner('client'), 'client', 'quota', ['check', 'spend']);
  return {
    install: (source: string) => kernel.send(admin, 'install', source),
    request: (method: string, input: unknown) => kernel.send(client, method, input),
    inspect: () => ({ ...describe(), remaining, history: history.map(row => ({ ...row })) }),
  };
}
