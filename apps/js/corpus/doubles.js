// doubles.js — computing with doubles (CTK-040). Every non-integral number comes from a computation, never from a
// literal: node's listing prints a non-integral constant with six digits only, and V8 folds a division of two literals
// into one, so the fractions here come from dividing parameters.
function half(x) {
  return x / 2;
}
function ratio(a, b) {
  return a / b;
}
function average(a, b) {
  return (a + b) / 2;
}
function mean(n) {
  let s = 0;
  for (let i = 1; i <= n; i++) s += i / 4;
  return s / n;
}
// Newton's method: halving the error's exponent on each step
function root(x) {
  if (x <= 0) return 0;
  let g = x / 2;
  for (let i = 0; i < 40; i++) g = (g + x / g) / 2;
  return g;
}
function negativeZero(x) {
  return -x * 0;
}
function remainder(a, b) {
  return a % b;
}
function lerp(a, b, t) {
  return a + (b - a) * t;
}
// compound interest, rounded to cents by flooring through ToInt32
function compound(principal, percent, years) {
  let x = principal;
  for (let i = 0; i < years; i++) x = x + (x * percent) / 100;
  return ((x * 100) | 0) / 100;
}
function harmonic(n) {
  let s = 0;
  for (let i = 1; i <= n; i++) s = s + 1 / i;
  return s;
}
function isWhole(x) {
  return x % 1 === 0;
}
const t = ratio(1, 4);
console.log(half(7), half(-3), ratio(1, 3), ratio(2, 3), average(1, 2), mean(10));
console.log(root(2), root(10), root(1000000), root(0));
console.log(ratio(0, 0), ratio(1, 0), ratio(-1, 0), negativeZero(5), negativeZero(-5), Object.is(negativeZero(5), -0));
console.log(remainder(half(11), 2), remainder(-7, half(5)), remainder(ratio(1, 3), ratio(1, 7)), remainder(5, 0), remainder(-4, 2));
console.log(lerp(0, 10, t), lerp(-5, 5, half(1)), compound(1000, 5, 10), compound(250, 7, 30), harmonic(100));
console.log(isWhole(4), isWhole(half(5)), isWhole(ratio(0, 0)));
