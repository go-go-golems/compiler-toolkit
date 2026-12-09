// literals.js — objects and arrays made from others: {...o} (CloneObject) and {...o, k: v} (an own property defined on
// the copy), [...xs], [...xs, v] and [...xs, ...ys] (the second spread is iterated by hand: GetIterator, then the
// iterator protocol's test that each result is an object), delete in sloppy code, regular expression literals, and
// `this` in a sloppy function called without a receiver (the global object).
function copy(o) {
  return { ...o };
}
function extended(o, v) {
  return { ...o, extra: v };
}
function spreadOne(xs) {
  return [...xs];
}
function append(xs, v) {
  return [...xs, v];
}
function concat(xs, ys) {
  return [...xs, ...ys];
}
function remove(o, k) {
  return delete o[k];
}
function removeX(o) {
  return delete o.x;
}
function matches(s) {
  return /ab+c/gi.test(s);
}
function zeroes(s) {
  return s.replace(/o/g, '0');
}
function receiver() {
  return typeof this;
}
const p = {};
p.x = 1;
p.y = 2;
const frozen = Object.freeze(copy(p));
const xs = [];
xs.push(1, 2);
console.log(copy(p), extended(p, 3), spreadOne(xs), spreadOne('abc'), append(xs, 9), concat(xs, 'yz'));
console.log(remove(p, 'y'), p, removeX(frozen), frozen, matches('xABBCx'), matches('ac'), zeroes('foo boo'), receiver());
