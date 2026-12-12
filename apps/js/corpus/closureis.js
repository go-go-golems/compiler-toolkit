// closureis.js — the closure check of a call's dispatch on its profiled targets (CTK-JS-018 R4: closure_is inline). At
// apply's site: closures of one function made in different contexts (one target: each runs with its own context), a
// function of the program, a bound function of it (not a closure: the check's instance-type test), and from a cold
// caller a number, which is not a function (a TypeError, caught). The training run sees them all, so the site
// dispatches on nothing; closure-is.test.ts drops the targets that are not functions of the program from the profile,
// and the site then dispatches on the closures and inc and meets the bound function and the number unprepared.

function inc(x) {
  return x + 1;
}
function maker(k) {
  return function (x) {
    return x * k;
  };
}
function apply(f, x) {
  return f(x);
}
function safe(f, x) {
  try {
    return apply(f, x);
  } catch (e) {
    return e instanceof TypeError ? -1 : -2;
  }
}

function run(n) {
  const twice = maker(2);
  const thrice = maker(3);
  const bound = inc.bind(null);
  const fs = [inc, twice, thrice, bound];
  let t = 0;
  for (let i = 0; i < n; i++) t = (t + apply(fs[i & 3], i & 1023)) | 0;
  return t;
}

console.log(run(20000));
console.log(safe(5, 1), safe(maker(7), 6), safe(inc, 41));
console.log(run(100));
