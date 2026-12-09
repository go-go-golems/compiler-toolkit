// closures: closures that make closures and call each other: per unit, two closures made (an adder and a composition)
// and called, and a counter's context updated.
function adder(k) {
  return function (x) {
    return (x + k) | 0;
  };
}
function compose(f, g) {
  return function (x) {
    return g(f(x));
  };
}
function counter() {
  let c = 0;
  return function () {
    c = (c + 1) | 0;
    return c;
  };
}
function run(n) {
  const inc = counter();
  const add3 = adder(3);
  let s = 0;
  for (let i = 0; i < n; i++) {
    const f = compose(add3, adder(i & 15));
    s = (s + f(i) + inc()) | 0;
  }
  return s;
}
console.log(run(N));
