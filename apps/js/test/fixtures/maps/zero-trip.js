const N = 3000;
// R2c: a loop's invariant check and loads move to its entry, where they run even when the loop runs zero times; called
// with zero trips on an object of another map, and with a map change between the loop's iterations' callers, the
// hoisted check fails (an unnecessary bailout) and the results stay right
function P(x, y) { this.x = x; this.y = y; }
function Q(y, x) { this.y = y; this.x = x; }
function sum(o, n) {
  let s = 0;
  for (let i = 0; i < n; i++) s = (s + o.x * i + o.y) | 0;
  return s;
}
let r = 0;
for (let k = 0; k < N; k++) r = (r + sum(new P(k, 2), 8)) | 0;
for (let k = 0; k < N; k++) r = (r + sum(new Q(k, 3), k & 1 ? 0 : 3)) | 0;
r = (r + sum({ y: 1 }, 0) + sum({ x: 1.5, y: 2 }, 4)) | 0;
console.log(r);
