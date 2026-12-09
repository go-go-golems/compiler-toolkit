// series: three floating-point series summed in doubles (Leibniz's pi, the harmonic sum, an alternating sum of
// inverse squares), one term of each per unit; printed by number-to-string.
function run(n) {
  let pi = 0;
  let h = 0;
  let q = 0;
  let sign = 1;
  for (let k = 0; k < n; k++) {
    pi += sign / (2 * k + 1);
    h += 1 / (k + 1);
    q += sign / ((k + 1) * (k + 1));
    sign = -sign;
  }
  return 4 * pi + ' ' + h + ' ' + q;
}
console.log(run(N));
