// respeculate.js — re-speculation after a bailout (CTK-JS-022): long loops whose int32 values leave int32 after the
// training run, shorter, saw only small ones: an accumulator chain truncated by `| 0` whose sum leaves int32 once
// (props's loop, started near the limit), and a product that leaves int32 for good (gcd's). Compiled with that
// profile, each loop's guard fails once and the loop goes on in its OSR version, whose sums and products are doubles.

function Point(x, y) {
  this.x = x;
  this.y = y;
}
function make(i) {
  return { x: i & 255, y: (i >> 8) & 255, z: i & 7 };
}
function step(p, q) {
  p.x = (p.x + q.x) & 1023;
  p.y = (p.y + q.y) & 1023;
  return p.x + p.y;
}
function sumX(o) {
  return o.x + o.y;
}

function chain(n) {
  const acc = new Point(1, 2);
  let t = 2144700000;
  for (let i = 0; i < n; i++) {
    const a = make(i);
    const b = new Point(i & 15, i & 31);
    t = (t + step(acc, a) + step(acc, b) + sumX(a) + sumX(b) + a.z) | 0;
  }
  return t;
}

function product(n) {
  let m = 0;
  for (let i = 1; i <= n; i++) m = (m + ((i * 1048573) % 1000003)) | 0;
  return m;
}

// the training run (respeculate.test.ts) defines `training`: loops too short to leave int32 (chain's first sum leaves it at
// i = 1,281, product's at i = 2,049), and long enough to get OSR versions (at least 1,000 back edges: whole.ts OSR_TRIPS)
const small = typeof training !== 'undefined';
console.log(chain(small ? 1100 : 1800), product(small ? 1500 : 3000));
