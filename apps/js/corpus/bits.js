function hash(n) {
  let h = 2166136261;
  for (let i = 0; i < n; i++) {
    h = h ^ (i & 255);
    h = (h * 16777619) | 0;
    h = (h << 5) ^ (h >>> 27) ^ (h >> 3);
  }
  return h;
}
function popcount(x) {
  let c = 0;
  while (x) {
    x &= x - 1;
    c++;
  }
  return c;
}
function div(a, b) {
  return a / b;
}
function ops(a, b) {
  const r = [];
  r.push(a + b, a - b, a * b, a % b, a ** b, a | b, a ^ b, a & b, a << b, a >> b, a >>> b);
  r.push(-a, ~a, a < b, a <= b, a > b, a >= b, a == b, a === b, typeof a, !a);
  return r.join(" ");
}
console.log(hash(10), hash(1000), popcount(255), popcount(-1), div(7, 2), div(1, 0), div(-1, 0), div(0, -5));
console.log(ops(7, 3));
console.log(ops(-7, 3));
console.log(ops("7", 3));
console.log(ops(2147483647, 1));
console.log(ops(null, undefined));
