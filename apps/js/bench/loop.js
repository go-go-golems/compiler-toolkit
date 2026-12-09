// loop: int32 arithmetic in one loop: a xorshift32 step, a mask, adds; every value stays an int32 (a Smi). One step
// per unit.
function run(n) {
  let x = 2463534242 | 0;
  let s = 0;
  for (let i = 0; i < n; i++) {
    x ^= x << 13;
    x ^= x >> 17;
    x ^= x << 5;
    s = (s + (x & 0xffff) - (i & 7)) | 0;
  }
  return s;
}
console.log(run(N));
