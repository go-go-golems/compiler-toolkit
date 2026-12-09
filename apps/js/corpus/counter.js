function makeCounter(start) {
  let n = start;
  return function next(step) {
    n = n + step;
    return n;
  };
}
const a = makeCounter(10);
const b = makeCounter(100);
console.log(a(1), a(2), b(5), a(3), typeof a, a.name, a.length);
