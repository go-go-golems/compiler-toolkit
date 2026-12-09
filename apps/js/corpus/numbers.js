// numbers.js — numbers without a profile (CTK-JS-013): every operator on a grid of Numbers through functions whose
// parameters the static types make unboxed (they are called only directly, with Numbers) and through ones that stay
// generic (their closure escapes); ToInt32 at its edges; -0, NaN and the infinities through every path; operands that
// are objects (valueOf, a throwing one) reaching operators on doubles, in JavaScript's order; direct calls with missing
// and extra arguments, `this`, recursion, a named function expression calling itself, an exception thrown through a
// function whose result is a double, booleans and int32s returned unboxed. Non-integral values come from computations
// (node's listing prints a constant with six digits only).
function show(x) {
  if (x === 0 && 1 / x < 0) return '-0';
  return '' + x;
}
const third = 1 / 3;
const VALUES = [0, -0, 1, -1, 1 / 2, -5 / 2, third, 2147483647, -2147483648, 2147483648, 4294967296, 4294967297 + 1 / 2, 9007199254740993, 0 / 0, 1 / 0, -1 / 0, 1e308, 5e-324];

// unboxed: called only here, only with Numbers (the unary + of an element)
function typed(a, b) {
  let s = show(a + b) + ' ' + show(a - b) + ' ' + show(a * b) + ' ' + show(a / b) + ' ' + show(a % b);
  s += ' ' + show(a & b) + ' ' + show(a | b) + ' ' + show(a ^ b) + ' ' + show(a << b) + ' ' + show(a >> b) + ' ' + show(a >>> b);
  s += ' ' + (a < b) + (a <= b) + (a > b) + (a >= b) + (a == b) + (a === b) + (a != b) + (a !== b);
  s += ' ' + show(-a) + ' ' + show(~a) + ' ' + (a ? 't' : 'f') + ' ' + show(a ** 2);
  let c = a;
  c++;
  let d = b;
  d--;
  return s + ' ' + show(c) + ' ' + show(d);
}
// generic: the same operators on values whose types nothing proves (the closure escapes through `apply`)
function generic(a, b) {
  let s = show(a + b) + ' ' + show(a - b) + ' ' + show(a * b) + ' ' + show(a / b) + ' ' + show(a % b);
  s += ' ' + show(a & b) + ' ' + show(a | b) + ' ' + show(a ^ b) + ' ' + show(a << b) + ' ' + show(a >> b) + ' ' + show(a >>> b);
  s += ' ' + (a < b) + (a <= b) + (a > b) + (a >= b) + (a == b) + (a === b) + (a != b) + (a !== b);
  s += ' ' + show(-a) + ' ' + show(~a) + ' ' + (a ? 't' : 'f') + ' ' + show(a ** 2);
  let c = a;
  c++;
  let d = b;
  d--;
  return s + ' ' + show(c) + ' ' + show(d);
}
function apply(f, a, b) {
  return f(a, b);
}
let differ = 0;
for (let i = 0; i < VALUES.length; i++)
  for (let j = 0; j < VALUES.length; j++) {
    const t = typed(+VALUES[i], +VALUES[j]);
    const g = apply(generic, VALUES[i], VALUES[j]);
    if (t !== g) differ++;
    if ((i + j) % 5 === 0) console.log(show(VALUES[i]), show(VALUES[j]), t);
  }
console.log('typed and generic differ', differ);

// ToInt32 and ToUint32 at their edges, typed
function int32s(x) {
  return show(x | 0) + ' ' + show(x >>> 0) + ' ' + show(x >> 1) + ' ' + show(~x) + ' ' + show(x & 0xffff);
}
const EDGES = [2147483647.5, 2147483648, -2147483648.5, -2147483649, 4294967295, 4294967296, 4294967301.75, -4294967297, 9007199254740992, 1e21, -1e21, 1.5e300, 0 / 0, 1 / 0, -1 / 0, -0, 5e-324, -0.75];
for (const e of EDGES) console.log('int32', show(e), int32s(+e));

// a loop of doubles and an int32 that meet in one variable
function mixed(n) {
  let v = 0;
  let k = 0;
  for (let i = 0; i < n; i++) {
    v = i % 3 === 0 ? (v | 0) + 1 : v + 1 / 4;
    k = (k + i * 7) | 0;
  }
  return show(v) + ' ' + k;
}
console.log('mixed', mixed(10), mixed(1000));

// int32 sums that only `| 0` and `>>> 0` read are computed modulo 2^32; one that is also read whole is a double
function wrap(a, b, c) {
  const s = a + b;
  return ((a + b - c) | 0) + ' ' + ((a + b) >>> 0) + ' ' + ((a - b + c - a) | 0) + ' ' + (s | 0) + ' ' + s;
}
console.log('wrap', wrap(2147483647, 2147483647, -2147483648), wrap(-2147483648, -1, 2147483647), wrap(7, 8, 9));
// loop counters at the top of int32: i < m and i <= constant keep i + 1 an int32
function top(m) {
  let n = 0;
  let last = 0;
  for (let i = 2147483640; i < m; i++) {
    n++;
    last = i;
  }
  for (let j = 2147483643; j <= 2147483646; j++) last = last ^ j;
  return n + ' ' + last;
}
console.log('top', top(2147483647), top(2147483641), top(-5));

// series in doubles: the boxes are made after the loop only
function series(n) {
  let pi = 0;
  let sign = 1;
  for (let k = 0; k < n; k++) {
    pi += sign / (2 * k + 1);
    sign = -sign;
  }
  return 4 * pi;
}
console.log('series', series(1000), series(0));

// mandel's point: doubles in a loop, called directly with doubles (test/numbers-code.test.ts reads its compiled code)
function point(cr, ci) {
  let zr = 0;
  let zi = 0;
  let k = 0;
  while (k < 50 && zr * zr + zi * zi <= 4) {
    const t = zr * zr - zi * zi + cr;
    zi = 2 * zr * zi + ci;
    zr = t;
    k++;
  }
  return k;
}
let inside = 0;
for (let y = -12; y <= 12; y++) for (let x = -24; x <= 8; x++) inside += point(x / 12, y / 12);
console.log('mandel', inside);

// objects reaching operators on doubles: valueOf runs once per use, in operand order, and its exception propagates
let trace = '';
const o = {
  valueOf() {
    trace += 'o';
    return 3;
  },
};
const p = {
  valueOf() {
    trace += 'p';
    return 1 / 4;
  },
};
const bad = {
  valueOf() {
    trace += 'x';
    throw new RangeError('no number');
  },
};
function sub(a, b) {
  return a - b;
}
function less(a, b) {
  return a < b;
}
function scaled(a) {
  return (a * 3) / 2;
}
console.log('order', sub(o, p), sub(p, o), sub(1 / 2, o), less(o, 5 / 2), less(5 / 2, p), scaled(o), trace);
trace = '';
let q = o;
q++;
console.log('increment', q, -o, ~p, o | 0, p >>> 0, trace);
try {
  console.log('never', sub(1 / 2, bad));
} catch (e) {
  console.log('caught', String(e), trace);
}
try {
  console.log('never', scaled(bad));
} catch (e) {
  console.log('caught', e.message, trace);
}

// direct calls: missing and extra arguments, `this`, recursion, a named function expression
function optional(a, b) {
  return b === undefined ? a * 2 : a * b;
}
console.log('optional', optional(3 / 2), optional(3 / 2, 4), optional(3 / 2, 4, 5));
function self() {
  return typeof this;
}
console.log('this', self());
function fact(n) {
  return n <= 1 ? 1 : n * fact(n - 1);
}
console.log('fact', fact(20), fact(25), fact(171), fact(1 / 2));
const count = function down(n) {
  return n < 1 ? 0 : 1 + down(n - 1);
};
console.log('named', count(7), count(5 / 2));

// a closure that escapes and is also called directly: its parameters stay tagged
function twice(x) {
  return x + x;
}
console.log('twice', twice(1 / 8), twice('ab'), apply(twice, 'cd'), apply(twice, 2.25));

// booleans and int32s as results
function big(x) {
  return x > 1000;
}
function low(x) {
  return x & 255;
}
let bigs = 0;
let lows = 0;
for (let i = 0; i < 3000; i += 7) {
  if (big(i / 2)) bigs++;
  lows += low(i * 3);
}
console.log('results', bigs, lows, big(2000), low(-1), String(big(1)));

// ToBoolean of -0, NaN and fractions; strings meeting numbers
function truthy(x) {
  return x ? 'yes' : 'no';
}
console.log('truthy', truthy(-0), truthy(0 / 0), truthy(1 / 1e300 / 1e300), truthy(1 / 3), truthy(-1 / 0));
function concat(x) {
  return 'n=' + x + (x + 1) + '!';
}
console.log('concat', concat(-0), concat(1 / 4), concat(1e21), concat(0 / 0));
