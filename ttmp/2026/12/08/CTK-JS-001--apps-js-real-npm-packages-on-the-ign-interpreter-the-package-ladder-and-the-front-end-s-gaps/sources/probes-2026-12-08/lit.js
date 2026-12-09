function f(n) {
  const o = { a: 1, b: 'two', c: n, d: [1, 2.5, 'x'] };
  const k = 3.141592653589793;
  return [o, k, [n, 1]];
}
console.log(JSON.stringify(f(7)));
