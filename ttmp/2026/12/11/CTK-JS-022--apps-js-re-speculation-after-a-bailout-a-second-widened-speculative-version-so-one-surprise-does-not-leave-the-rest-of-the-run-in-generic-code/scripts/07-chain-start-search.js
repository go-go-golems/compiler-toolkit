// 07-chain-start-search.js — CTK-JS-022: for corpus/respeculate.js's chain (props's loop started near the int32
// limit), which partial sum of the accumulator chain first leaves int32 for each start value, keeping the starts whose
// first add (props's @67, the one v1 guards) overflows first, between iterations 900 and 1,400; and where gcd-like
// products i * K leave int32. `node scripts/07-chain-start-search.js` (the searches of diary step 3, in one file).
function Point(x, y) { this.x = x; this.y = y; }
function make(i) { return { x: i & 255, y: (i >> 8) & 255, z: i & 7 }; }
function step(p, q) { p.x = (p.x + q.x) & 1023; p.y = (p.y + q.y) & 1023; return p.x + p.y; }
function sumX(o) { return o.x + o.y; }
const out = x => x > 2147483647 || x < -2147483648;
for (let t0 = 2141500000; t0 <= 2145000000; t0 += 20000) {
  const acc = new Point(1, 2); let t = t0; const first = {};
  for (let i = 0; i < 1600; i++) {
    const a = make(i); const b = new Point(i & 15, i & 31);
    const s = [t + step(acc, a)]; s.push(s[0] + step(acc, b)); s.push(s[1] + sumX(a)); s.push(s[2] + sumX(b)); s.push(s[3] + a.z);
    s.forEach((x, k) => { if (out(x) && !(k in first)) first[k] = i; });
    t = s[4] | 0;
  }
  if (first[0] !== undefined && first[0] === Math.min(...Object.values(first)) && first[0] > 900 && first[0] < 1400) console.log(t0, JSON.stringify(first));
}
for (const K of [104729, 1048573]) for (let i = 1; ; i++) if (i * K > 2147483647) { console.log(`i * ${K} leaves int32 at`, i); break; }
