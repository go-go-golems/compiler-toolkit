// 12-timing-compare.mjs — two tools/bench-js run results (.md) side by side: for each workload, the run time (ms,
// "JS: run time" table) of the chosen builds before → after, and the ratio after/before.
// node 12-timing-compare.mjs BEFORE.md AFTER.md [builds…]   (default: ours ours-pgo)
import { readFileSync } from 'node:fs';
const [b, a, ...want] = process.argv.slice(2);
const builds = want.length ? want : ['ours', 'ours-pgo'];
const table = f => {
  const t = readFileSync(f, 'utf8').split('\n## ').find(s => s.startsWith('JS: run time, median ms'));
  const rows = t.split('\n').filter(l => l.startsWith('| js/'));
  const head = t.split('\n').find(l => l.startsWith('| workload')).split('|').map(s => s.trim());
  return new Map(rows.map(r => { const c = r.split('|').map(s => s.trim()); return [c[1], Object.fromEntries(head.map((h, i) => [h, parseFloat(c[i].replace('*', ''))]))]; }));
};
const B = table(b), A = table(a);
console.log(`| workload | ${builds.map(x => `${x} before → after (ms) | ratio`).join(' | ')} |`);
console.log(`|---|${builds.map(() => '---:|---:').join('|')}|`);
for (const [w, r] of A) {
  const o = B.get(w);
  if (!o) continue;
  console.log(`| ${w} | ${builds.map(x => `${o[x]} → ${r[x]} | ${(r[x] / o[x]).toFixed(2)}`).join(' | ')} |`);
}
