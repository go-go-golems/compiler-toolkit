import { arithmeticFault, components, encode, encodeReal, numeric } from './arithmetic.ts';
import { isString, text } from './array-text.ts';
import type { Machine } from './machine.ts';
import { typeFault } from './faults.ts';
import { floatFormat } from './float-formats.ts';
import type { Word } from './heap.ts';
import { coerceSequence } from './sequences.ts';
import { list, unpack } from './list.ts';
import { asFloat, isFloat } from './real.ts';
import type { World } from './world.ts';

/** Matching is always the first case, including for parameterized types. */
export function coerce(w: World, machine: Machine, args: Word[]): Word {
  return w.types.expanded(args[1], type => convert(w, machine, args, type));
}

function convert(w: World, machine: Machine, args: Word[], type: Word): Word {
  const [value, original] = args, { heap: h } = w;
  if (w.types.matches(value, type)) return value;
  const [target, part] = h.kind(type) === 'pair' ? unpack(w, type) : [type];
  const invalid = () => typeFault(w, value, original, 'cannot coerce to requested type');
  if (target === w.cl('CHARACTER') || target === w.cl('BASE-CHAR') || target === w.cl('STANDARD-CHAR')) {
    const chars = h.kind(value) === 'symbol' ? w.symbol(value).name : isString(h, value) ? text(h, value) : '';
    if (Array.from(chars).length !== 1) return invalid();
    const result = h.character(chars);
    return w.types.matches(result, type) ? result : invalid();
  }
  if (target === w.cl('FUNCTION') || target === w.cl('COMPILED-FUNCTION')) {
    if (h.kind(value) === 'symbol') return machine.fn(value);
    if (h.kind(value) === 'pair' && h.get(value, 0) === w.cl('LAMBDA'))
      return machine.call(w.cl('EVAL'), [list(h, [w.cl('FUNCTION'), value])])[0];
    return invalid();
  }
  if (!numeric(h.kind(value))) return coerceSequence(w, value, type) ?? invalid();
  const { real, imag } = components(h, value);
  const fail = arithmeticFault(w, 'COERCE', args);
  if (target === w.cl('COMPLEX')) {
    const any = part === undefined || part === w.cl('*');
    const component = any ? w.cl('*') : w.types.complexPart(part);
    const format = any || component === w.cl('FLOAT')
      ? isFloat(real) ? real.format : any ? undefined : 'single' : floatFormat(w, component);
    if (format) return encode(h, {
      real: asFloat(real, format, fail, 'explicit'),
      imag: imag === undefined ? { value: 0, format } : asFloat(imag, format, fail, 'explicit'),
    });
    // The imaginary part is exactly zero. A rational result is canonical.
    if (imag === undefined && !isFloat(real) && (any || w.types.matches(value, part))) return value;
    return invalid();
  }
  const format = target === w.cl('FLOAT') ? 'single' : floatFormat(w, target);
  if (!format || imag !== undefined) return invalid();
  const result = encodeReal(h, asFloat(real, format, fail, 'explicit'));
  return w.types.matches(result, type) ? result : invalid();
}
