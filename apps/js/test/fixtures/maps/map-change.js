const N = 3000;
// objects gain a property, lose one (dictionary mode) and get a new prototype between calls of a hot loop's function,
// and in the middle of the loop: the loop's map checks must fail and the results stay right
function work(o, d, n, at) {
  let s = 0;
  for (let i = 0; i < n; i++) {
    s = (s + o.a + o.b + d.a + d.b) | 0;
    o.a = (o.a + 1) & 1023;
    if (i === at) { o.c = 7; delete d.c; }
  }
  return s;
}
const o = { a: 1, b: 2 };
const d = { a: 1, b: 2, c: 3 };
let r = work(o, d, N, -1);
o.c = 5;
delete d.c;
r = (r + work(o, d, N, -1)) | 0;
Object.setPrototypeOf(o, { z: 1 });
r = (r + work(o, d, N, -1)) | 0;
r = (r + work({ a: 1, b: 2 }, { a: 1, b: 2, c: 3 }, N, N >> 1)) | 0;
console.log(r + o.c);
