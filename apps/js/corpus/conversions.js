// conversions.js — tests of a value's type and the conversions JavaScript makes on the way: typeof compared with each
// literal (TestTypeOf, `other` for a literal no typeof gives), instanceof, in, unary + (ToNumber), template literals
// (ToString), !! (ToBoolean), and computed keys in object literals (ToName; an anonymous function defined under a
// computed key is named after it; an object literal with __proto__: null).
function kind(x) {
  if (typeof x === 'number') return 'number';
  if (typeof x === 'string') return 'string';
  if (typeof x === 'symbol') return 'symbol';
  if (typeof x === 'boolean') return 'boolean';
  if (typeof x === 'bigint') return 'bigint';
  if (typeof x === 'undefined') return 'undefined';
  if (typeof x === 'function') return 'function';
  if (typeof x === 'object') return 'object';
  return 'unreachable';
}
function never(x) {
  return typeof x === 'nothing';
}
function isArray(x) {
  return x instanceof Array;
}
function has(o, k) {
  return k in o;
}
function number(x) {
  return +x;
}
function text(a, b) {
  return `${a} and ${b}!`;
}
function truthy(x) {
  return !!x;
}
function keyed(k, v) {
  return { [k]: v };
}
function named(k) {
  const o = { [k]: function () {
    return 1;
  } };
  return o[k].name;
}
function bare(k) {
  const o = { __proto__: null, [k]: 2 };
  return Object.getPrototypeOf(o) === null;
}
const point = {};
point.x = 1;
console.log(kind(1), kind('s'), kind(Symbol('s')), kind(true), kind(BigInt(5)), kind(undefined), kind(kind), kind(null), kind(point));
console.log(never(1), isArray([]), isArray(point), has(point, 'x'), has(point, 'y'), has([], 'length'));
console.log(number('42'), number(true), number(''), number('x'), text(1, 'two'), text(point, null));
console.log(truthy(0), truthy(''), truthy('0'), truthy(point), keyed('a', 1), keyed(7, 'seven'), named('hello'), bare('z'));
