function sum(n) { let s = 0; for (let i = 0; i < n; i++) s += i; return s; }
function guarded(xs) {
  let t = 0;
  for (const x of xs) {
    try { if (x < 0) throw new RangeError('negative'); t += x; } catch (e) { t -= 1; } finally { t *= 2; }
  }
  return t;
}
console.log(sum(10), guarded([1, -2, 3]));
