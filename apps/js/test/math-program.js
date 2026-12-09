// Math in a whole program: every function on special values, the constants, -0 and NaN, max/min/hypot with any number
// of arguments, and ToNumber of every argument in order (valueOf of objects that log)
function row(name, f) {
  console.log(name, f(0), f(-0), f(1), f(-1), f(0.5), f(2.5), f(-2.5), f(3), f(10), f(1e-300), f(1e300), f(Infinity), f(-Infinity), f(NaN), f(Math.PI), f(1e22), f('2'), f(null), f(undefined), f(true));
}
row('abs', Math.abs);
row('acos', Math.acos);
row('acosh', Math.acosh);
row('asin', Math.asin);
row('asinh', Math.asinh);
row('atan', Math.atan);
row('atanh', Math.atanh);
row('ceil', Math.ceil);
row('cbrt', Math.cbrt);
row('expm1', Math.expm1);
row('clz32', Math.clz32);
row('cos', Math.cos);
row('cosh', Math.cosh);
row('exp', Math.exp);
row('floor', Math.floor);
row('fround', Math.fround);
row('log', Math.log);
row('log1p', Math.log1p);
row('log2', Math.log2);
row('log10', Math.log10);
row('round', Math.round);
row('sign', Math.sign);
row('sin', Math.sin);
row('sinh', Math.sinh);
row('sqrt', Math.sqrt);
row('tan', Math.tan);
row('tanh', Math.tanh);
row('trunc', Math.trunc);
console.log(Math.atan2(1, -1), Math.atan2(-0, -1), Math.atan2(-0, 0), Math.pow(2, 0.5), Math.pow(10, -5), Math.imul(0x7fffffff, 3), Math.imul(-1, 8));
console.log(Math.hypot(3, 4, 12), Math.hypot(), Math.hypot(-0), Math.hypot(NaN, Infinity), Math.hypot(1e200, 1e200), Math.hypot(1, 2, 3, 4, 5, 6, 7));
console.log(Math.max(), Math.min(), Math.max(1, 3, 2), Math.min(1, -0, 0), Math.max(-0, 0), Math.max(1, NaN, 3), Math.min(4, 2, 8, -1, 6));
console.log(Math.E, Math.LN10, Math.LN2, Math.LOG10E, Math.LOG2E, Math.PI, Math.SQRT1_2, Math.SQRT2);
console.log(Math.sin.length, Math.max.length, Math.random.length, Math.hypot.length, Math.atan2.name, typeof Math.random());
const r = Math.random();
console.log(r >= 0, r < 1);
// ToNumber of every argument, in order, even after a NaN
function logged(name, v) {
  return { valueOf: function () { console.log('valueOf', name); return v; } };
}
console.log(Math.max(logged('a', 1), logged('b', NaN), logged('c', 3)));
console.log(Math.hypot(logged('d', 3), logged('e', 4)));
console.log(Math.atan2(logged('y', 1), logged('x', 2)));
