// What the types know: an op made with `means` has the arity and the attributes of its spec, and a meaning is checked
// against the vocabulary. These are type tests: the type-check is what runs them.

import { test } from 'node:test';
import { tk } from '@go-go-golems/compiler-toolkit';
import { means } from '@go-go-golems/ctk-meaning';
import type { Meaning, Words } from '@go-go-golems/ctk-meaning';
import { Dsp } from './dsp.ts';

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
const expect = <T extends true>(): T => true as T;

test('builders, attributes and meanings are typed', () => {
  Dsp.module().fn('f', ['x'], (b, x) => {
    const v = b.clamp(x, { lo: 0, hi: 1 });
    expect<Equal<typeof v.lo, number>>();
    // @ts-expect-error clamp takes one argument
    if (false) b.clamp(x, x, { lo: 0, hi: 1 });
    // @ts-expect-error clamp has no attribute `top`
    if (false) b.clamp(x, { lo: 0, top: 1 });
    b.ret(b.add(v, x));
  });
  means({ args: 1, attrs: { by: 'i32' } }, ({ i32 }, [x], attrs) => {
    expect<Equal<typeof attrs, { by: number }>>();
    return i32.rotl(x, attrs.by);
  });
  const spec = means({ wordAttrs: true, attrs: { value: 'i32' } }, (_, __, { value }) => value);
  expect<Equal<typeof spec.wordAttrs, boolean | undefined>>();
  // @ts-expect-error Wasm has no i32.power
  means({ args: 2 }, ({ i32 }, [x, y]) => i32.power(x, y));
  // @ts-expect-error clz takes one argument
  means({ args: 2 }, ({ i32 }, [x, y]) => i32.clz(x, y));
  // @ts-expect-error an argument is not a number to compare
  means({ args: 1 }, (_, [x]) => (x > 0 ? x : 0));
  // a helper takes the words, for any kind of value; a meaning for `extend` is a Meaning
  const saturate = <V>({ i32 }: Words<V>, x: V) => i32.max_s(-32768, i32.min_s(x, 32767));
  const sum: Meaning = (m, [x, y]) => saturate(m, m.i32.add(x, y));
  means({ args: 2 }, sum);
  // an op of any number of arguments
  tk.ir('sums').use(tk.frag.cfg).op('sum', means({ args: '*' }, ({ i32 }, xs) => xs.reduce((a, b) => i32.add(a, b))));
});
