// math.ts — the Math object of compiled programs (CTK-JS-004 design-doc/01 §5.8): one row of builtins.ts's table. Its
// functions are runtime/math.rtq's builtins, with V8's `length`s and in node 22.23.5's property order; they are writable,
// configurable and not enumerable, and the constants are neither writable, enumerable nor configurable (ECMAScript
// §21.3). Math[Symbol.toStringTag] waits for symbols.

import { ATTR } from './image.ts';
import type { BuiltinObject } from './builtins.ts';
// runtime/math.rtq's tables, scratch arrays and random state, as image objects
import './mathtables.ts';

/** [name, length] of each function, in node 22.23.5's order (Object.getOwnPropertyNames(Math)); the builtin is
 * `Math<Name>` */
export const MATH_FUNCTIONS: [string, number][] = [
  ['abs', 1], ['acos', 1], ['acosh', 1], ['asin', 1], ['asinh', 1], ['atan', 1], ['atanh', 1], ['atan2', 2], ['ceil', 1], ['cbrt', 1],
  ['expm1', 1], ['clz32', 1], ['cos', 1], ['cosh', 1], ['exp', 1], ['floor', 1], ['fround', 1], ['hypot', 2], ['imul', 2], ['log', 1],
  ['log1p', 1], ['log2', 1], ['log10', 1], ['max', 2], ['min', 2], ['pow', 2], ['random', 0], ['round', 1], ['sign', 1], ['sin', 1],
  ['sinh', 1], ['sqrt', 1], ['tan', 1], ['tanh', 1], ['trunc', 1],
];

const CONSTANTS: [string, number][] = [
  ['E', Math.E], ['LN10', Math.LN10], ['LN2', Math.LN2], ['LOG10E', Math.LOG10E], ['LOG2E', Math.LOG2E], ['PI', Math.PI],
  ['SQRT1_2', Math.SQRT1_2], ['SQRT2', Math.SQRT2],
];

export const MATH_OBJECT: BuiltinObject = {
  name: 'MathObject',
  kind: 'object',
  prototype: 'ObjectPrototype',
  props: [
    ...MATH_FUNCTIONS.map(([key, length]) => ({ key, value: { fn: `Math${key[0].toUpperCase()}${key.slice(1)}`, length, name: key }, attrs: ATTR.dontEnum })),
    ...CONSTANTS.map(([key, number]) => ({ key, value: { number }, attrs: ATTR.readOnly | ATTR.dontEnum | ATTR.dontDelete })),
  ],
};
