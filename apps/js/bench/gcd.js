// gcd: Euclid's algorithm with %, one pair per unit (pairs of a few million, so about 15 steps each).
function gcd(a, b) {
  while (b !== 0) {
    const t = a % b;
    a = b;
    b = t;
  }
  return a;
}
function run(n) {
  let s = 0;
  for (let i = 1; i <= n; i++) s = (s + gcd((i * 7919) % 1000003, ((i * 104729) % 999983) + 1)) | 0;
  return s;
}
console.log(run(N));
