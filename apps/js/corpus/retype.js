// retype.js — inlined callees whose float64 results the caller wants as int32s (CTK-JS-018 R5): sums and differences
// of int32s at the int32 boundary (an overflow, after training saw small values), the same truncated by `| 0`
// (wrapping), -0 and NaN from a negation and a division, and a product past 2^53, which no rule may make an int32
// product. The training run is the program itself; a profile of Smis only (guarded-wrong, retype.test.ts) narrows
// every call's result to an int32, which the boundary calls, -0 and NaN then break: each bails out.

function add(a, b) {
  return a + b;
}
function sub(a, b) {
  return a - b;
}
function mul(a, b) {
  return a * b;
}
function neg(a) {
  return -a;
}
function div(a, b) {
  return a / b;
}
function sumX(o) {
  return o.x + o.y;
}

function run(n, lo, hi) {
  let t = 0;
  let w = 0;
  for (let i = 0; i < n; i++) {
    const x = (i & 1023) | lo;
    const y = (i & 511) | hi;
    t = (t + add(x, y) + sub(x, y)) | 0;
    w = (w + (add(x, hi) | 0) + (sub(lo, y) | 0)) | 0;
    t = (t + sumX({ x: x, y: y })) | 0;
  }
  return t + ':' + w;
}

function signs(n, z) {
  let c = 0;
  let m = 0;
  let e = 0;
  let g = 0;
  for (let i = 0; i < n; i++) {
    const k = (i & 7) | z;
    g = g - neg(k);
    c = c + div((k * 4) | 0, 2 + z);
    e = e + div(k, k);
    m = (m + mul(2147483647 - k, 2147483647 - (i & 255))) | 0;
  }
  return g + ' ' + c + ' ' + m + ' ' + e + ' ' + 1 / neg(z) + ' ' + div(z, z);
}

console.log(run(20000, 0, 0));
console.log(run(3000, 2147482624, -2147483648));
console.log(run(3000, -2147483648, 2147483136));
console.log(run(2000, 1073741824, 1073741824));
console.log(signs(5000, 1));
console.log(signs(5000, 0));
