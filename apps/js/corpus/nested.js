function inner(x) {
  return x + 2147483647;
}
function middle(x) {
  return inner(x) - 1;
}
function outer(x) {
  return middle(x) * 2;
}
console.log(outer(0), outer(1), outer(-5));
