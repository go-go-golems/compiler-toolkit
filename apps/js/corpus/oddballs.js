// oddballs.js — undefined, null, true and false in compiled code (CTK-040): in arithmetic, comparisons, == and ===,
// ToBoolean, typeof tests, missing arguments, booleans as values.
function plus(a, b) {
  return a + b;
}
function times(a, b) {
  return a * b;
}
function less(a, b) {
  return a < b;
}
function loose(a, b) {
  return a == b;
}
function strict(a, b) {
  return a === b;
}
function isNothing(x) {
  return x == null;
}
function truthy(x) {
  return x ? 1 : 0;
}
function not(x) {
  return !x;
}
function kind(x) {
  if (typeof x === 'number') return 1;
  if (typeof x === 'undefined') return 2;
  if (typeof x === 'boolean') return 3;
  if (typeof x === 'object') return 4;
  if (typeof x === 'string') return 5;
  return 6;
}
function given(a, b, c) {
  let n = 0;
  if (a !== void 0) n++;
  if (b !== void 0) n++;
  if (c !== void 0) n++;
  return n;
}
function orElse(a, b) {
  return a ?? b;
}
function both(a, b) {
  return a && b;
}
function either(a, b) {
  return a || b;
}
function above(n) {
  return n > 2;
}
function countThirds(n) {
  let c = 0;
  for (let i = 0; i < n; i++) {
    const third = i % 3 === 0;
    c = c + third;
  }
  return c;
}
function quotient(a, b) {
  return a / b;
}
function negate(x) {
  return -x;
}
function invert(x) {
  return ~x;
}
function increment(x) {
  return ++x;
}
console.log(plus(1, true), plus(true, true), plus(null, 5), plus(undefined, 1), plus(false, null), times(true, 7), times(null, -1));
console.log(less(null, 1), less(undefined, 1), less(false, true), less(1, null), less(true, 2));
console.log(loose(null, undefined), loose(null, 0), loose(undefined, false), loose(true, 1), loose(false, 0), loose(1, 1), loose(quotient(0, 0), quotient(0, 0)));
console.log(strict(null, null), strict(null, undefined), strict(1, true), strict(true, true), strict(0, -0), strict(quotient(0, 0), quotient(0, 0)));
console.log(isNothing(null), isNothing(undefined), isNothing(0), isNothing(false));
console.log(truthy(0), truthy(-0), truthy(quotient(0, 0)), truthy(2), truthy(null), truthy(undefined), truthy(true), truthy(false), not(0), not(1));
console.log(kind(1), kind(undefined), kind(true), kind(null), kind(quotient(0, 0)));
console.log(given(), given(1), given(1, 2), given(1, undefined, 3), given(1, 2, 3, 4));
console.log(orElse(null, 3), orElse(undefined, 4), orElse(0, 5), orElse(false, 6), both(1, 2), both(0, 2), both(null, 2), either(0, 2), either(false, null), either(3, 4));
console.log(above(3), above(2), countThirds(10), negate(true), negate(null), negate(undefined), negate(false), invert(true), invert(undefined), increment(null), increment(false));
