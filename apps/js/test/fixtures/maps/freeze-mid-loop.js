const N = 3000;
// an object frozen in the middle of a loop that stores into it: the store's map check fails (the frozen map is another),
// and the generic store is silently refused (sloppy mode)
function P(x) { this.x = x; this.y = 0; }
function work(ps, n, at) {
  let s = 0;
  for (let i = 0; i < n; i++) {
    const p = ps[i & 1];
    p.y = (p.y + i) & 1023;
    s = (s + p.x + p.y) | 0;
    if (i === at) Object.freeze(ps[1]);
  }
  return s;
}
const ps = [new P(1), new P(2)];
let r = work(ps, N, -1);
r = (r + work(ps, N, N >> 1)) | 0;
r = (r + work(ps, N, -1)) | 0;
console.log(r, ps[1].y);
