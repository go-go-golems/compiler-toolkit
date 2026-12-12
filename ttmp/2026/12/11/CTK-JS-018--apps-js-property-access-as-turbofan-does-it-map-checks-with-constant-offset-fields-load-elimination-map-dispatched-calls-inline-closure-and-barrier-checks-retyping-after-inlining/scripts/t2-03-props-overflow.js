// t2-03-props-overflow.js — the iteration at which bench/props.js's first checked add (t + step(acc, a), run@67)
// leaves int32: compiled code bails out there and runs the rest of the invocation in run's generic region. node t2-03-props-overflow.js
function Point(x, y) { this.x = x; this.y = y; }
function make(i) { return { x: i & 255, y: (i >> 8) & 255, z: i & 7 }; }
function step(p, q) { p.x = (p.x + q.x) & 1023; p.y = (p.y + q.y) & 1023; return p.x + p.y; }
function sumX(o) { return o.x + o.y; }
const acc = new Point(1, 2); let t = 0;
for (let i = 0; i < 40000000; i++) { const a = make(i); const b = new Point(i & 15, i & 31);
  const s1 = t + step(acc, a); if (s1 > 2147483647 || s1 < -2147483648) { console.log('overflow at', i); break; }
  const s2 = s1 + step(acc, b);
  t = (s2 + sumX(a) + sumX(b) + a.z) | 0; }
