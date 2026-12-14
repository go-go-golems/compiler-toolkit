import { hostFunc, instantiate } from '@go-go-golems/ctk-run';
import type { MidProgram } from '@go-go-golems/ctk-mid';
import { resolve } from './math.ts';
import { portServices } from './ports.ts';
import { Objects, type System } from './objects.ts';
import { parseNumber } from './numeric-syntax.ts';
import { FALSE, REAL, realText } from './values.ts';

type Service = (objects: Objects, ...args: bigint[]) => bigint;
export const services = new Map<string, Service>([
  ...portServices,
  ['%observe', (o, value) => { o.observe?.(value, o.view, false); return value; }],
  ['%observe-condition', (o, value) => { o.observe?.(value, o.view, true); return value; }],
  ['%parse-number', (o, s, base) => {
    const n = parseNumber(o.text(s), Number(base >> 2n), true);
    return n === undefined ? FALSE : o.number(n);
  }],
  ['%real-text', (o, x) => o.spelling(realText(o.view.getFloat64(Number(x - REAL), true)))],
]);

export function createInstance(program: MidProgram, observe?: Objects['observe'], system: System = {}) {
  let objects: Objects;
  const instance = instantiate(program, (module, name) => {
    if (module !== 'scheme') return resolve(module, name);
    const f = services.get(name);
    if (!f) return undefined;
    return { kind: 'func', value: hostFunc({ params: Array(f.length - 1).fill('i64'), results: ['i64'] },
      args => [f(objects, ...args as bigint[])]) };
  });
  objects = new Objects(instance, system);
  objects.observe = observe;
  return instance;
}
