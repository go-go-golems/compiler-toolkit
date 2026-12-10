// tofixed.js — Number.prototype.toFixed (CTK-JS-016: React's server renderer of a page with prices called it, and
// compiled code had no toFixed): the exact decimal value of the double rounded at f digits with ties up, so 1.005 is
// 1.00 (it is 1.00499…) and 0.125 is 0.13; zeros padded on either side; the sign of a negative number that rounds to
// zero kept; NaN, the infinities and 10^21 or more as toString; the digits argument converted and checked.
function fixed(x, f) {
  return x.toFixed(f);
}
const xs = [0, -0, 1, -1, 0.5, 1.5, 2.5, -2.5, 1.005, 1.045, 0.125, 0.375, 12.34, 99.995, 9.995, 999.9999, 0.0001, -0.0001, 123456789.123456789,
  1e-7, 5e-324, 1.7976931348623157e308, 1e20, 1e21, 999999999999999900000, 0.1, 0.2, 0.3, 1 / 3, 2 / 3, Math.PI, -Math.E, 4.35, 8.345, 1.45, 2 ** 53, 2 ** 70,
  NaN, Infinity, -Infinity, 1234.5678, 0.000001234, 1e-10];
for (let i = 0; i < xs.length; i++) {
  let line = '';
  for (let f = 0; f <= 20; f += 1) line += ' ' + fixed(xs[i], f);
  console.log(String(xs[i]), line);
}
console.log((5e-324).toFixed(100));
console.log((0.1).toFixed(100));
console.log((123.456).toFixed());
console.log((123.456).toFixed(undefined), (123.456).toFixed(null), (123.456).toFixed('2'), (123.456).toFixed(1.9), (123.456).toFixed(-0.5), (123.456).toFixed(NaN));
const price = cents => '$' + (cents / 100).toFixed(2);
let all = '';
for (let c = 0; c < 300; c += 7) all += price(c * 333 + 17) + ' ';
console.log(all);
function tryFixed(x, f) {
  try {
    return x.toFixed(f);
  } catch (e) {
    return e.name + ': ' + e.message;
  }
}
console.log(tryFixed(1, 101), tryFixed(1, -1), tryFixed(1, Infinity), tryFixed(NaN, 200), tryFixed(1, 100).length);
console.log(Number.prototype.toFixed.length, typeof (2).toFixed, new Number(2.5).toFixed(1));
