function sum(n) {
  let s = 0;
  for (let i = 0; i < n; i++) s += i;
  return s;
}
console.log(sum(10), sum(100000));
