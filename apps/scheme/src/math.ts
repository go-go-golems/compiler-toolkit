import { f64, f64bits } from '@go-go-golems/ctk-mid';
import { hostFunc } from '@go-go-golems/ctk-run';
import type { Resolver } from '@go-go-golems/ctk-run';

// One typed import per reachable operation. The Wasm host supplies { math: Math }.
// Mid represents floating-point arguments and results as their IEEE bits.
export const math = new Map<string, (...args: number[]) => number>([
  ['exp', Math.exp], ['log', Math.log], ['sin', Math.sin], ['cos', Math.cos], ['tan', Math.tan],
  ['asin', Math.asin], ['acos', Math.acos], ['atan', Math.atan], ['atan2', Math.atan2],
]);

export const resolve: Resolver = (module, name) => {
  const op = module === 'math' && math.get(name);
  if (!op) return undefined;
  return { kind: 'func', value: hostFunc({ params: Array(op.length).fill('f64'), results: ['f64'] },
    args => [f64bits(op(...args.map(x => f64(x as bigint))))]) };
};
