// self time of the functions under every frame named NAME (inclusive tree), by function
import { readFileSync } from 'node:fs';
const [file, name] = process.argv.slice(2);
const p = JSON.parse(readFileSync(file, 'utf8'));
const byId = new Map(p.nodes.map(n => [n.id, n]));
const parent = new Map();
for (const n of p.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
const dt = new Map();
p.samples.forEach((id, i) => dt.set(id, (dt.get(id) ?? 0) + (p.timeDeltas[i] ?? 0)));
const key = n => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.replace(/^.*\/(packages|apps)\//, '$1/')}:${n.callFrame.lineNumber + 1}`;
const out = new Map(); let total = 0;
for (const [id, t] of dt) {
  let c = id, under = false;
  while (c !== undefined) { if (byId.get(c).callFrame.functionName === name) { under = true; break; } c = parent.get(c); }
  if (!under) continue;
  total += t;
  const k = key(byId.get(id));
  out.set(k, (out.get(k) ?? 0) + t);
}
console.log(`under ${name}: ${(total / 1e6).toFixed(2)} s`);
for (const [k, t] of [...out].sort((a, b) => b[1] - a[1]).slice(0, 12)) console.log(`${(t / 1e6).toFixed(2).padStart(7)} s  ${k}`);
