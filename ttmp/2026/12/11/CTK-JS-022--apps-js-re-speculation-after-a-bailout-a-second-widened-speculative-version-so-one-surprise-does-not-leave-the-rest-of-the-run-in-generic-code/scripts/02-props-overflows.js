// every add of props's run at N = 40,000,000 that leaves int32: first iteration and count, per bytecode offset
function Point(x, y) { this.x = x; this.y = y; }
function make(i) { return { x: i & 255, y: (i >> 8) & 255, z: i & 7 }; }
function step(p, q) { p.x = (p.x + q.x) & 1023; p.y = (p.y + q.y) & 1023; return p.x + p.y; }
function sumX(o) { return o.x + o.y; }
const out = (x) => x > 2147483647 || x < -2147483648;
const first = {}, count = {};
const note = (k, i) => { if (!(k in first)) first[k] = i; count[k] = (count[k] ?? 0) + 1; };
const acc = new Point(1, 2); let t = 0; const N = 40000000;
for (let i = 0; i < N; i++) { const a = make(i); const b = new Point(i & 15, i & 31);
  const s1 = t + step(acc, a); if (out(s1)) note('@67', i);
  const s2 = s1 + step(acc, b); if (out(s2)) note('@79', i);
  const s3 = s2 + sumX(a); if (out(s3)) note('@90', i);
  const s4 = s3 + sumX(b); if (out(s4)) note('@101', i);
  const s5 = s4 + a.z; if (out(s5)) note('@109', i);
  t = s5 | 0; }
console.log(JSON.stringify({ first, count, t }));
