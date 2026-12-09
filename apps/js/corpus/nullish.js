// nullish.js — null and undefined: === and !== against each as a condition (the jumps that test the accumulator for
// null or undefined) and as a value, == null, ?? and ?. .
function classify(x) {
  if (x === null) return 'null';
  if (x === undefined) return 'undefined';
  if (x !== null && x !== undefined) return 'value';
  return 'never';
}
function flags(x) {
  const isNull = x === null;
  const isUndefined = x === undefined;
  const isNullish = x == null;
  return '' + isNull + ' ' + isUndefined + ' ' + isNullish;
}
function orDefault(x, d) {
  return x ?? d;
}
function inner(o) {
  return o?.inner?.value;
}
const deep = {};
deep.inner = {};
deep.inner.value = 42;
const shallow = {};
console.log(classify(null), classify(undefined), classify(0), classify('s'));
console.log(flags(null), flags(undefined), flags(false));
console.log(orDefault(null, 1), orDefault(undefined, 2), orDefault(0, 3), orDefault('', 4));
console.log(inner(deep), inner(shallow), inner(null), inner(undefined));
