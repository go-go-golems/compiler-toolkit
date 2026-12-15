import type { Word } from './heap.ts';
import { formats, type FloatFormat } from './real.ts';
import type { World } from './world.ts';

const names = [
  ['SHORT-FLOAT', 'single'], ['SINGLE-FLOAT', 'single'],
  ['DOUBLE-FLOAT', 'double'], ['LONG-FLOAT', 'double'],
] as const;

export function floatFormat(w: World, name: Word): FloatFormat | undefined {
  for (const [type, format] of names) if (name === w.cl(type)) return format;
}

export function floatConstants(w: World) {
  const bind = (name: string, value: number, format: FloatFormat) =>
    w.symbol(w.cl(name)).value.defineConstant(() => w.heap.float(value, format));
  bind('PI', Math.PI, 'double');
  for (const [name, format] of names) {
    const { digits, min, max } = formats[format];
    const spacing = 2 ** (1 - digits);
    // A tie at 1 rounds back to 1. Take the successor of the halfway
    // distance. The spacing immediately below 1 is half that above it.
    const epsilon = (1 + spacing) * 2 ** -digits;
    bind(name + '-EPSILON', epsilon, format);
    bind(name + '-NEGATIVE-EPSILON', epsilon / 2, format);
    for (const sign of [1, -1]) {
      const label = sign === 1 ? 'POSITIVE-' : 'NEGATIVE-';
      bind('MOST-' + label + name, sign * (2 - spacing) * 2 ** max, format);
      bind('LEAST-' + label + name, sign * 2 ** (min - digits + 1), format);
      bind('LEAST-' + label + 'NORMALIZED-' + name, sign * 2 ** min, format);
    }
  }
  const variable = w.symbol(w.cl('*READ-DEFAULT-FLOAT-FORMAT*'));
  variable.special = true;
  variable.value.set(w.cl('SINGLE-FLOAT'));
}
