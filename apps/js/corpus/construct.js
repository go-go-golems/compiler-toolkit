// construct.js — new: functions as constructors and their prototypes, a constructor that returns an object (the result)
// and one that returns a number (ignored: an integer function, which is compiled, must not be called compiled by new),
// new with a spread (ConstructWithSpread), calls with a spread (CallWithSpread), host constructors.
function Point(x, y) {
  this.x = x;
  this.y = y;
}
Point.prototype.norm1 = function () {
  return Math.abs(this.x) + Math.abs(this.y);
};
function Pair(a, b) {
  const o = {};
  o.first = a;
  o.second = b;
  return o;
}
function twice(n) {
  return n + n;
}
function add3(a, b, c) {
  return a + b + c;
}
const p = new Point(3, -4);
const args = [];
args.push(1, 2, 3);
const q = new Point(...args);
console.log(p.norm1(), p instanceof Point, q.x, q.y, q.norm1(), new Pair(1, 2).second, twice(21), typeof new twice(21));
console.log(add3(...args), Math.max(...args), add3(0, ...args));
const set = new Set();
set.add(1);
set.add(1);
set.add(2);
const e = new Error('bad ' + set.size);
console.log(e.message, e instanceof Error, set.size, new Array(3).length);
