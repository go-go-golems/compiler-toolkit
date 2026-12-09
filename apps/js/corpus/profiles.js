// profiles.js — what a training run's profile records (CTK-JS-014, src/profile.ts): arithmetic that leaves int32 only
// past a size (the series kernel's (k + 1) * (k + 1) at 46341), doubles, monomorphic, polymorphic and megamorphic call
// sites, many closures of one function, string and object property loads with their holders, instances of a function
// of the program, keyed loads that see holes and indices past the end, typeof and a truthiness test
// without a feedback slot, and loops (back edges).
function square(k) {
  return k * k;
}
function squares(from, to) {
  let s = 0;
  for (let k = from; k < to; k++) s += square(k) % 1000;
  return s;
}
function half(x) {
  return x / 2;
}
function one() {
  return 1;
}
function two() {
  return 2;
}
function three() {
  return 3;
}
function four() {
  return 4;
}
function five() {
  return 5;
}
function callAll(fs) {
  let s = 0;
  for (let i = 0; i < fs.length; i++) s += fs[i]();
  return s;
}
function callTwo(f, g) {
  return f() + g();
}
function adder(k) {
  return function (x) {
    return x + k;
  };
}
function Point(x, y) {
  this.x = x;
  this.y = y;
}
Point.prototype.sum = function () {
  return this.x + this.y;
};
function code(s, i) {
  return s.charCodeAt(i) + s.length;
}
function at(a, i) {
  return a[i];
}
function kind(v) {
  return typeof v;
}
function truthy(v) {
  return v ? 1 : 0;
}
let total = 0;
// int32 until 46341 squared, a HeapNumber after
total += squares(46330, 46345);
for (let i = 0; i < 10; i++) total += half(i);
// one call site per state: a monomorphic site, a polymorphic one (two targets), a megamorphic one (five)
for (let i = 0; i < 3; i++) total += callTwo(one, two);
total += callAll([one, two, three, four, five]);
// a site that calls a new closure of one function each time
for (let i = 0; i < 4; i++) total += adder(i)(10);
const p = new Point(3, 4);
const q = new Point(5, 6);
total += p.sum() + q.sum() + code('hello', 1) + code('hi', 0);
const holes = [1, , 3];
total += at(holes, 0) + (at(holes, 1) === undefined ? 10 : 0) + (at(holes, 5) === undefined ? 20 : 0) + at([7, 8], 1);
const kinds = [kind(1), kind('a'), kind(p), kind(undefined)].join(',');
total += truthy(0) + truthy('x') + truthy(p) + truthy(null);
console.log(total, kinds);
