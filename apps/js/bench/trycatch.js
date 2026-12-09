// trycatch: exceptions in a loop: per unit a call through try/catch/finally whose callee throws a number one time in
// three; every 1024th unit an Error object thrown and its message read.
function check(i) {
  if (i % 3 === 0) throw i;
  return i;
}
function guarded(i) {
  let r = 0;
  try {
    r = check(i);
  } catch (e) {
    r = -e;
  } finally {
    r = (r + 1) | 0;
  }
  return r;
}
function run(n) {
  let s = 0;
  for (let i = 0; i < n; i++) {
    s = (s + guarded(i)) | 0;
    if ((i & 1023) === 0) {
      try {
        throw new RangeError('r' + i);
      } catch (e) {
        s = (s + e.message.length) | 0;
      }
    }
  }
  return s;
}
console.log(run(N));
