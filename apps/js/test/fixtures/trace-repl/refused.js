// refused.js: one function the whole-program compiler refuses (a BigInt in an object literal, CTK-JS-006) beside one
// it compiles; the stages file's refusal test (test/stages.test.ts)
function big() {
  return { n: 10n };
}
function inc(x) {
  return x + 1;
}
console.log(inc(1), typeof big().n);
