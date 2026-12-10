// arrays: element loads and stores by index: a sieve over an array of small integers, and prefix sums over an array of
// doubles; per unit one sieve of 1000 and one pass over 1000 doubles.
function sieve(flags, m) {
  let count = 0;
  for (let i = 0; i < m; i++) flags[i] = 1;
  for (let i = 2; i < m; i++) {
    if (flags[i] === 1) {
      count++;
      for (let j = i + i; j < m; j += i) flags[j] = 0;
    }
  }
  return count;
}
function sums(xs, m, r) {
  let s = 0;
  for (let i = 0; i < m; i++) {
    xs[i] = (i + r) * 0.5;
  }
  for (let i = 1; i < m; i++) xs[i] = xs[i] + xs[i - 1];
  for (let i = 0; i < m; i++) s += xs[i];
  return s;
}
function run(n) {
  const flags = [];
  const xs = [];
  for (let i = 0; i < 1000; i++) {
    flags.push(0);
    xs.push(0.5);
  }
  let t = 0;
  for (let r = 0; r < n; r++) t = (t + sieve(flags, 1000) + (sums(xs, 1000, r & 7) % 1000)) | 0;
  return t;
}
console.log(run(N));
