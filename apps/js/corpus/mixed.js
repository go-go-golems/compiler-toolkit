// mixed.js — integers that leave int32, and integers and doubles in one computation (CTK-040).
function factorial(n) {
  let r = 1;
  for (let i = 2; i <= n; i++) r = r * i;
  return r;
}
function power2(n) {
  let x = 1;
  for (let i = 0; i < n; i++) x = x + x;
  return x;
}
function unsigned(x) {
  return x >>> 0;
}
function mix(a, b) {
  return (a * 3 + b / 2) | 0;
}
function middle(a, b) {
  return (a + b) >> 1;
}
function compare(a, b) {
  if (a < b) return -1;
  if (a > b) return 1;
  if (a === b) return 0;
  return 2;
}
function triangle(n) {
  return (n * (n + 1)) / 2;
}
function digits(n) {
  let c = 0;
  while (n >= 1) {
    n = n / 10;
    c++;
  }
  return c;
}
function highest(n) {
  let m = n;
  while (n !== 1) {
    n = n % 2 === 0 ? n / 2 : 3 * n + 1;
    if (n > m) m = n;
  }
  return m;
}
function wrap(x) {
  return x | 0;
}
function quotient(a, b) {
  return a / b;
}
function shifts(x, n) {
  return (x << n) + (x >> n) + (x >>> n);
}
console.log(factorial(5), factorial(13), factorial(20), factorial(25));
console.log(power2(10), power2(31), power2(32), power2(53), power2(60));
console.log(unsigned(-1), unsigned(-2147483648), unsigned(5), wrap(power2(32) + 7), wrap(power2(31)), wrap(-power2(31) - 1));
console.log(mix(7, 5), mix(-7, 5), middle(2147483647, 1), middle(-3, 0), compare(1, 2), compare(3, 2), compare(2, 2), compare(0, quotient(0, 0)));
console.log(triangle(10), triangle(100000), triangle(3000000), digits(12345678901), digits(7), digits(0));
console.log(highest(27), highest(77031), highest(1000000));
console.log(shifts(1, 31), shifts(-1, 1), shifts(123456789, 40), shifts(power2(33) + 5, 2));
