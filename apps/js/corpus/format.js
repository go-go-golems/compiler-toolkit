// format.js — console.log's formatting (CTK-JS-003): format strings (%s %d %i %f %c %%, missing and extra arguments),
// -0, functions named and anonymous, and closures without arrays: in loops over captured let bindings, three levels
// deep, and counters as in counter.js.
console.log('%s is %d years', 'Bob', 42);
console.log('%d %i %f', '42.5', '42.5', '42.5');
console.log('%i', -3.9, 'extra', 1);
console.log('100%% sure %s', 'yes');
console.log('%s and %s', 'one');
console.log('%c styled', 'color: red', 'after');
console.log('%x %s', 'unknown', 'kept');
console.log('%s', -0, 0, -0);
console.log(-0, 0, '-0', 1 / -0);
console.log('%d', -0);
console.log('a', 1, true, null, undefined, 'b');
console.log('%s', null, undefined, true, 5.5);
console.log('trailing %');
console.log('%', 1);
console.log();
console.log('');
function named() {}
const anonymous = function () {};
const arrow = () => 1;
console.log(named, anonymous, arrow, function () {}, console.log);
console.log(typeof named, typeof console.log, named.name, anonymous.name, arrow.name, named.length, console.log.name);
function makeCounter(start) {
  let n = start;
  return function next(step) {
    n = n + step;
    return n;
  };
}
const a = makeCounter(10);
const b = makeCounter(100);
console.log(a(1), a(2), b(5), a(3), typeof a, a.name, a.length);
let fs = null;
for (let i = 0; i < 4; i++) {
  const prev = fs;
  fs = function () {
    return (prev ? prev() + ',' : '') + i;
  };
}
console.log(fs());
function outer(x) {
  return function middle(y) {
    return function inner(z) {
      x = x + 1;
      return x * 100 + y * 10 + z;
    };
  };
}
const m = outer(1);
const i1 = m(2);
const i2 = m(3);
console.log(i1(4), i2(5), i1(6), m(7)(8));
let total = 0;
function adder(k) {
  return function () {
    total += k;
    return total;
  };
}
const add2 = adder(2);
const add5 = adder(5);
console.log(add2(), add5(), add2(), total);
console.log(adder.call(null, 3)(), named.call(undefined), Object.prototype.toString.call(named));
