// A small task-specific IR for the tests: integer sample arithmetic, as a filter or a mixer would use it. Its ops have
// meanings and nothing else, but for two black boxes: a sample that is read, and a call to the outside.

import { tk } from '@go-go-golems/compiler-toolkit';
import { means } from '@go-go-golems/ctk-meaning';

export const makeDsp = () => tk.ir('dsp').use(tk.frag.edges)
  .op('const', means({ wordAttrs: true, attrs: { value: 'i32' } }, (_, __, { value }) => value))
  .op('add', means({ args: 2 }, ({ i32 }, [x, y]) => i32.add(x, y)))
  .op('sub', means({ args: 2 }, ({ i32 }, [x, y]) => i32.sub(x, y)))
  .op('mul', means({ args: 2 }, ({ i32 }, [x, y]) => i32.mul(x, y)))
  .op('div', means({ args: 2, effect: 'trap' }, ({ i32 }, [x, y]) => i32.div_s(x, y)))
  .op('shl', means({ args: 2 }, ({ i32 }, [x, y]) => i32.shl(x, y)))
  .op('shr', means({ args: 2 }, ({ i32 }, [x, y]) => i32.shr_s(x, y)))
  .op('and', means({ args: 2 }, ({ i32 }, [x, y]) => i32.and(x, y)))
  .op('lt', means({ args: 2 }, ({ i32 }, [x, y]) => i32.lt_s(x, y)))
  .op('abs', means({ args: 1 }, (m, [x]) => m.select(m.i32.lt_s(x, 0), m.i32.sub(0, x), x)))
  .op('clamp', means({ args: 1, wordAttrs: true, attrs: { lo: 'i32', hi: 'i32' }, valid: ({ lo, hi }) => lo <= hi }, ({ i32 }, [x], { lo, hi }) => i32.max_s(lo, i32.min_s(x, hi))))
  /** the sum, or the nearest 16-bit number */
  .op('sat16', means({ args: 2 }, ({ i32 }, [x, y]) => i32.max_s(-32768, i32.min_s(i32.add(x, y), 32767))))
  /** a Q31 product, rounded: through 64 bits */
  .op('q31', means({ args: 2 }, ({ i32, i64 }, [x, y]) =>
    i32.wrap_i64(i64.shr_s(i64.add(i64.mul(i64.extend_i32_s(x), i64.extend_i32_s(y)), 1n << 30n), 31))))
  /** an index, checked against a length */
  .op('index', means({ args: 1, wordAttrs: true, attrs: { length: 'i32' }, valid: ({ length }) => length > 0, effect: 'trap' }, (m, [i], { length }) => {
    m.trapIf(m.i32.ge_u(i, length), 'index out of range');
    return i;
  }))
  .op('sample', { args: 1, effect: 'read', bounds: [-32768, 32767] })
  .op('send', { args: 1, effect: 'call', result: false });
export const Dsp = makeDsp();
