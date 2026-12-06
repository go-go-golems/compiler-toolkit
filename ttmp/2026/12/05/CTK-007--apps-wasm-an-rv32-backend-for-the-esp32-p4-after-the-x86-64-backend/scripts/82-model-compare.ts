// 82-model-compare.ts — CTK-007 R4: cycles of several 81-model-bench.ts runs side by side, as ratios to the first.
//   node 82-model-compare.ts BASE.json A.json [B.json …]
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

interface Row { name: string; n: number; checksum: string; cycles: number; instret: number }
const files = process.argv.slice(2);
const runs = files.map(f => (JSON.parse(readFileSync(f, 'utf8')) as { rows: Row[] }).rows);
const [base, ...rest] = runs;
const head = files.slice(1).map(f => basename(f, '.json'));
console.log(`| benchmark | ${basename(files[0], '.json')} Mcycles | ${head.join(' | ')} |`);
console.log(`|---|--:|${head.map(() => '--:').join('|')}|`);
const logs: number[][] = rest.map(() => []);
for (const b of base) {
  const cells = rest.map((r, i) => {
    const o = r.find(x => x.name === b.name && x.n === b.n);
    if (!o) return '—';
    logs[i].push(Math.log(o.cycles / b.cycles));
    return `${(o.cycles / b.cycles).toFixed(3)}${o.checksum === b.checksum ? '' : ' **≠**'}`;
  });
  console.log(`| ${b.name} | ${(b.cycles / 1e6).toFixed(2)} | ${cells.join(' | ')} |`);
}
console.log(`| **geomean** | | ${logs.map(l => Math.exp(l.reduce((a, x) => a + x, 0) / l.length).toFixed(4)).join(' | ')} |`);
