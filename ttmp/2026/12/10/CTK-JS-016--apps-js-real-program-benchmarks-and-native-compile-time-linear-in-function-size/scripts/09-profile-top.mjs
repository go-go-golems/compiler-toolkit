// top self time of a .cpuprofile, by function and source line, with the top callers' frames
import { readFileSync } from 'node:fs';
const p = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const top = Number(process.argv[3] ?? 30);
const byId = new Map(p.nodes.map(n => [n.id, n]));
const parent = new Map();
for (const n of p.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
const dt = new Map();
p.samples.forEach((id, i) => dt.set(id, (dt.get(id) ?? 0) + (p.timeDeltas[i] ?? 0)));
const total = [...dt.values()].reduce((a, b) => a + b, 0);
const key = n => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.replace(/^.*\/(packages|apps)\//, '$1/')}:${n.callFrame.lineNumber + 1}`;
const self = new Map(), callers = new Map();
for (const [id, t] of dt) {
  const n = byId.get(id);
  const k = key(n);
  self.set(k, (self.get(k) ?? 0) + t);
  // the first two callers
  let c = parent.get(id), chain = [];
  for (let d = 0; d < 3 && c !== undefined; d++, c = parent.get(c)) chain.push(key(byId.get(c)));
  const m = callers.get(k) ?? new Map();
  const ck = chain.join(' < ');
  m.set(ck, (m.get(ck) ?? 0) + t);
  callers.set(k, m);
}
console.log(`total ${(total / 1e6).toFixed(1)} s`);
for (const [k, t] of [...self].sort((a, b) => b[1] - a[1]).slice(0, top)) {
  console.log(`${(t / 1e6).toFixed(2).padStart(7)} s ${(100 * t / total).toFixed(1).padStart(5)}%  ${k}`);
  const best = [...callers.get(k)].sort((a, b) => b[1] - a[1])[0];
  console.log(`            < ${best[0]}`);
}
