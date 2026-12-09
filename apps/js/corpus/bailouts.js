// bailouts.js — an integer function whose compiled code bails out on every call (its product leaves int32 for every
// argument the program passes), called a hundred times, and one that bails out only on large arguments. The runtime
// stops trying a function's compiled code after a few bailouts; the output is node's either way.
function scaled(x) {
  return x * 65536 * 65536;
}
function square(x) {
  return x * x;
}
let s = 0;
let t = 0;
for (let i = 1; i <= 100; i++) {
  s += scaled(i) % 1000;
  t += square(i * 500);
}
console.log(s, t, square(46340), square(46341));
