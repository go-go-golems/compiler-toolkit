// logic.js — booleans as values: the constants true and false, ! on a boolean and on any value, || as a value, === true;
// decrements, a postfix increment whose old value is used, ** and ^ with a small constant; calls with no argument and
// with three, a method call with no argument; a global variable the program creates by assigning it (sloppy mode),
// and typeof of global names, one of them never defined.
function between(x, lo, hi) {
  const below = !(x >= lo);
  const above = !(x <= hi);
  return !(below || above);
}
function countdown(n) {
  let steps = 0;
  while (n > 0) {
    n--;
    --n;
    steps++;
  }
  return steps;
}
function postfix(a) {
  let i = a;
  const before = i++;
  return before * 10 + i;
}
function powers(x) {
  return (x ** 3) ^ 255;
}
function isTrue(v) {
  return v === true;
}
function sum3(a, b, c) {
  return a + b + c;
}
function zero() {
  return 0;
}
function sawTwo() {
  let seen = false;
  for (let i = 0; i < 3; i++) if (i === 2) seen = true;
  return seen;
}
const box = {};
box.size = function () {
  return 7;
};
tally = 0;
function bump(by) {
  tally = tally + by;
  return tally;
}
console.log(between(5, 1, 10), between(0, 1, 10), countdown(9), postfix(4), powers(3), isTrue(true), isTrue(1));
console.log(sum3(1, 2, 3), zero(), sawTwo(), box.size(), bump(2), bump(3), typeof tally, typeof notDefinedAnywhere);
