const N = 3000;
// a field that held numbers (a Double field: CTK-JS-015) gets a string between two calls of a hot loop's function, and
// in the middle of the loop: code that reads or writes the field as a double must not use its box any more
function P(x, y) { this.x = x; this.y = y; }
function work(ps, n, at) {
  let s = 0;
  for (let i = 0; i < n; i++) {
    const p = ps[i & 1];
    if (typeof p.x === 'number') p.x = p.x + 0.5;
    s = (s + (typeof p.x === 'number' ? p.x : p.x.length)) | 0;
    if (i === at) ps[1].x = 'abcd';
  }
  return s;
}
const ps = [new P(1.5, 2), new P(3.5, 4)];
let r = work(ps, N, -1);
ps[0].x = 'abc';
r = (r + work(ps, N, -1)) | 0;
r = (r + work([new P(1.5, 2), new P(3.5, 4)], N, N >> 1)) | 0;
console.log(r);
