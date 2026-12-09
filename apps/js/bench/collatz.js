// collatz: one Collatz trajectory per unit, of the starts 1..99999 in turn (every value stays below 2^31, so a Smi):
// branches, a shift for x / 2, 3x + 1.
function steps(x) {
  let k = 0;
  while (x !== 1) {
    x = (x & 1) === 0 ? x >> 1 : 3 * x + 1;
    k++;
  }
  return k;
}
function run(n) {
  let best = 0;
  let at = 0;
  let total = 0;
  for (let i = 0; i < n; i++) {
    const x = (i % 99999) + 1;
    const k = steps(x);
    total = (total + k) | 0;
    if (k > best) {
      best = k;
      at = x;
    }
  }
  return best + ' ' + at + ' ' + total;
}
console.log(run(N));
