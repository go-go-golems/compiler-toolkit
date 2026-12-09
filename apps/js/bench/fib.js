// fib: recursion and calls: one fib(20..23) per unit, summed in int32. The bench prepends `const N = <n>;`.
function fib(n) {
  return n < 2 ? n : fib(n - 1) + fib(n - 2);
}
function run(n) {
  let s = 0;
  for (let i = 0; i < n; i++) s = (s + fib(20 + (i & 3))) | 0;
  return s;
}
console.log(run(N));
