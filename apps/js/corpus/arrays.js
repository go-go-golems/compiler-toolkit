// arrays.js — arrays that grow and are indexed: a sieve whose array grows by assignment past its end, a table of rows
// (arrays of arrays), insertion sort in place, an array with a hole, and one cut short by setting its length. Every
// array starts as [] and grows by push or by index.
function sieve(n) {
  const composite = [];
  for (let i = 0; i <= n; i++) composite[i] = false;
  const primes = [];
  for (let i = 2; i <= n; i++) {
    if (composite[i]) continue;
    primes.push(i);
    for (let j = i * i; j <= n; j += i) composite[j] = true;
  }
  return primes;
}
function table(rows, cols) {
  const t = [];
  for (let r = 0; r < rows; r++) {
    const row = [];
    for (let c = 0; c < cols; c++) row.push(r * cols + c);
    t.push(row);
  }
  return t;
}
function transposeSum(t) {
  let s = 0;
  for (let c = 0; c < t[0].length; c++) for (let r = 0; r < t.length; r++) s = (s * 31 + t[r][c]) % 1000003;
  return s;
}
function sort(a) {
  for (let i = 1; i < a.length; i++) {
    const v = a[i];
    let j = i - 1;
    while (j >= 0 && a[j] > v) {
      a[j + 1] = a[j];
      j--;
    }
    a[j + 1] = v;
  }
  return a;
}
const primes = sieve(100);
const t = table(4, 5);
const shuffled = [];
for (let i = 0; i < 16; i++) shuffled.push((i * 7 + 3) % 16);
const holes = [];
holes[0] = 'a';
holes[3] = 'd';
const cut = table(1, 10)[0];
cut.length = 4;
console.log(primes.length, primes[primes.length - 1], primes.join(','));
console.log(transposeSum(t), t[3][4], sort(shuffled).join(' '), holes.length, holes[1], 1 in holes, cut.join(':'), cut[5]);
