'use strict';
// strict.js — strict code: `arguments` is an unmapped arguments object (CreateUnmappedArguments), rest parameters
// (CreateRestParameter), delete (DeletePropertyStrict), and a function called without a receiver sees `this` undefined.
function count() {
  return arguments.length;
}
function first() {
  return arguments[0];
}
function rest(a, ...more) {
  return a + more.length;
}
function sum(...xs) {
  let s = 0;
  for (let i = 0; i < xs.length; i++) s += xs[i];
  return s;
}
function receiver() {
  return this === undefined;
}
function remove(o, k) {
  return delete o[k];
}
const o = {};
o.a = 1;
o.b = 2;
console.log(count(), count(1, 2, 3), first('x', 'y'), rest(10), rest(10, 20, 30), sum(), sum(1, 2, 3, 4), receiver());
console.log(remove(o, 'a'), o, remove(o, 'missing'), o);
