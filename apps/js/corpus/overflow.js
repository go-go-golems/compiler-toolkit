// Checked int32 arithmetic in every operand form: nothing bounds the operands, so tjs keeps an overflow check on each,
// which x86-64 selects as the operation and jo (mid's overflow predicates): two registers, a constant on the right,
// a constant on the left. The calls below use small integers only, so the feedback is Smi everywhere.
function add(a, b) {
  return a + b;
}
function sub(a, b) {
  return a - b;
}
function mul(a, b) {
  return a * b;
}
function inc(a) {
  return a + 1;
}
function dec(a) {
  return a - 1;
}
function rsub(a) {
  return 1 - a;
}
function triple(a) {
  return a * 3;
}
function square(a) {
  return a * a;
}
let t = 0;
for (let i = -500; i < 500; i++) t = (t + add(i, 7) + sub(i, 7) + mul(i, 7) + inc(i) + dec(i) + rsub(i) + triple(i) + square(i)) | 0;
console.log(t, add(3, 4), sub(3, 4), mul(3, 4), inc(3), dec(3), rsub(3), triple(3), square(3));
