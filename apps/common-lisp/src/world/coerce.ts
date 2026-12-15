import { arithmeticFault, components, encode, encodeReal, numeric } from './arithmetic.ts';
import { typeFault } from './faults.ts';
import { floatFormat } from './float-formats.ts';
import type { Word } from './heap.ts';
import { coerceSequence } from './sequences.ts';
import { unpack } from './list.ts';
import { asFloat, isFloat } from './real.ts';
import type { World } from './world.ts';

/** Matching is always the first case, including for parameterized types. */
export function coerce(w: World, args: Word[]): Word {
  const [value, type] = args, { heap: h } = w;
  if (w.types.matches(value, type)) return value;
  const [target, part] = h.kind(type) === 'pair' ? unpack(w, type) : [type];
  const invalid = () => typeFault(w, value, type, 'cannot coerce to requested type');
  if (!numeric(h.kind(value))) return coerceSequence(w, value, type) ?? invalid();
  const { real, imag } = components(h, value);
  const fail = arithmeticFault(w, 'COERCE', args);
  if (target === w.cl('COMPLEX')) {
    const any = part === undefined || part === w.cl('*');
    const format = any || part === w.cl('FLOAT')
      ? isFloat(real) ? real.format : any ? undefined : 'single' : floatFormat(w, part);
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
