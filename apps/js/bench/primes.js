// primes: trial division, one odd number of a window above a million per unit; counts the primes and sums them.
function isPrime(p) {
  if (p % 2 === 0) return p === 2;
  for (let d = 3; d * d <= p; d += 2) if (p % d === 0) return false;
  return true;
}
function run(n) {
  let c = 0;
  let s = 0;
  for (let i = 0; i < n; i++) {
    const p = 1000001 + 2 * (i % 50000);
    if (isPrime(p)) {
      c++;
      s = (s + p) | 0;
    }
  }
  return c + ' ' + s;
}
console.log(run(N));
