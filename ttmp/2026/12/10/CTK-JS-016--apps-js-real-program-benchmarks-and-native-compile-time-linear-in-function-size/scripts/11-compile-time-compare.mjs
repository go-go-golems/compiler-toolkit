// 11-compile-time-compare.mjs — two `bench.ts compile-time` records (.json) side by side: the stages per program and ICs, before → after.
// node 11-compile-time-compare.mjs BEFORE.json AFTER.json > table.md
import { readFileSync } from 'node:fs';
const [b, a] = process.argv.slice(2).map(f => JSON.parse(readFileSync(f, 'utf8')));
const key = r => `${r.program} ${r.ics}`;
const B = new Map(b.records.map(r => [key(r), r]));
const fmt = x => (x === undefined ? '' : x >= 10000 ? (x / 1000).toFixed(1) + ' s' : Math.round(x) + ' ms');
const st = ['compileWhole', 'optimizeMid', 'compileMid', 'compileMid.allocate', 'compileMid.legalize'];
console.log('| program | ICs | ' + st.map(s => s.replace('compileMid.', '')).join(' | ') + ' | total |');
console.log('|---|---|' + st.map(() => '---:|').join('') + '---:|');
for (const r of a.records) {
  const o = B.get(key(r));
  if (!o) continue;
  const tot = x => ['compileWhole', 'optimizeMid', 'compileMid'].reduce((s, k) => s + (x.stages[k] ?? 0), 0);
  console.log(`| ${r.program} | ${r.ics} | ` + st.map(s => `${fmt(o.stages[s])} → ${fmt(r.stages[s])}`).join(' | ') + ` | ${fmt(tot(o))} → ${fmt(tot(r))} |`);
}
