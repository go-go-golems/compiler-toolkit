// What two details of the design are worth: a better value found in the same step is written over the worse one, and
// each row has a word for its origin. All pairs of a graph, as Wasm, the variants in turn, each time in a new instance.
// From the repository root: node --conditions=ctk-source <this file>
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { mid } from '@go-go-golems/ctk-mid';
import { numbers } from '../../../../../../apps/datalog/test/random.ts';

const here = fileURLToPath(new URL('.', import.meta.url)), median = (xs: number[]) => xs.slice().sort((a, b) => a - b)[xs.length >> 1];
const origin: [string, string] = ["if (improves) for (const { id } of predicates) tables[id].origins = take(tables[id].room);", ""];
const place: [string, string] = ["c.branch(b['i32.ge_u'](old, c.get(hi(t.id))), unseen, seen);", "c.branch(c.i(0), unseen, seen);"];
const variants: [string, [string, string][]][] = [['as designed', []], ['without origins', [origin]], ['always a new row', [place]]];
function graph(nodes: number, edges: number) {
  const next = numbers(1), int = (n: number) => Math.floor(next() * n);
  return Array.from({ length: edges }, () => `edge(n${int(nodes)},n${int(nodes)},${1 + int(100)}).`).join(' ');
}
const programs = {
  'all pairs, 400 nodes, 4,000 edges': graph(400, 4000) + ' dist(X, Y, min(W)) :- edge(X, Y, W). dist(X, Z, min(C + W)) :- dist(X, Y, C), edge(Y, Z, W).',
  'two recursive goals, 150 nodes, 1,500 edges': graph(150, 1500) + ' dist(X, Y, min(W)) :- edge(X, Y, W). dist(X, Z, min(C + D)) :- dist(X, Y, C), dist(Y, Z, D).',
};
const copies = variants.map((_, k) => `${here}../.variant-${k}`);
try {
  const modules = await Promise.all(variants.map(async ([, changes], k) => {
    cpSync(here + 'prototype', copies[k], { recursive: true });
    let text = readFileSync(copies[k] + '/mid.ts', 'utf8');
    for (const [from, to] of changes) { if (text.split(from).length !== 2) throw Error('not found: ' + from); text = text.replace(from, () => to); }
    writeFileSync(copies[k] + '/mid.ts', text);
    return { ...await import(copies[k] + '/mid.ts'), ...await import(copies[k] + '/index.ts') };
  }));
  for (const [name, source] of Object.entries(programs)) {
    console.log(name);
    const lowered = modules.map(m => m.withMid(m.datalog.compiler(source), { rows: 2 ** 20 }).get('mid')), times: number[][] = variants.map(() => []), dead: number[] = [];
    for (let run = 0; run < 9; run++) for (const [k, m] of modules.entries()) {
      const { report } = m.open(lowered[k], { plan: mid.standard });
      times[k].push(report.ms); dead[k] = report.relations.find((r: any) => r.name === 'dist').dead;
    }
    variants.forEach(([what], k) => console.log(`  ${what.padEnd(20)}${median(times[k]).toFixed(0).padStart(5)} ms (${Math.min(...times[k]).toFixed(0)} to ${Math.max(...times[k]).toFixed(0)})  ${String(dead[k]).padStart(8)} dead rows, ${(lowered[k].bytes / 2 ** 20).toFixed(0)} MB`));
  }
} finally { for (const c of copies) rmSync(c, { recursive: true, force: true }); }
