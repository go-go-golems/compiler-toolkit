// 06-compare-timing.ts — CTK-JS-017 Track A: a before/after table of two timed runs (tools/bench or tools/bench-js CSVs).
//
//   node 06-compare-timing.ts BEFORE.js.csv AFTER.js.csv     JS: run_ms per workload and build, after/before, geomeans
//   node 06-compare-timing.ts BEFORE.csv AFTER.csv           C: median per workload and build, after/before, geomeans
//
// Prints markdown: one row per workload, a column per build with "before → after (ratio)", then the geometric mean of
// the ratios per build, and the geometric mean of each run's ratio to the reference build (node or clang) before and after.
import { readFileSync } from 'node:fs';

const [beforePath, afterPath] = process.argv.slice(2);
if (!beforePath || !afterPath) throw new Error('usage: 06-compare-timing.ts BEFORE.csv AFTER.csv');

type Row = Record<string, string>;
const read = (p: string): Row[] => {
  const [head, ...lines] = readFileSync(p, 'utf8').trim().split('\n');
  const cols = head.split(',');
  return lines.map(l => Object.fromEntries(l.split(',').map((v, i) => [cols[i], v])));
};
const js = beforePath.endsWith('.js.csv');
const value = (r: Row) => Number(js ? r.run_ms : r.median) / (js ? 1 : 1e6);
const ref = js ? 'node' : 'clang';
const key = (r: Row) => `${r.workload}\t${r.build}`;
const index = (rows: Row[]) => new Map(rows.filter(r => r.ok === 'true' && value(r) > 0).map(r => [key(r), r]));
const before = index(read(beforePath));
const after = index(read(afterPath));
const workloads = [...new Set([...before.values()].map(r => r.workload))].filter(w => w !== 'js/startup');
const builds = [...new Set([...before.values()].map(r => r.build))];
const fmt = (x: number) => (x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2));
const geo = (xs: number[]) => (xs.length ? Math.exp(xs.reduce((s, x) => s + Math.log(x), 0) / xs.length) : NaN);

console.log(`| workload | ${builds.join(' | ')} |`);
console.log(`|---|${builds.map(() => '---:').join('|')}|`);
const ratios = new Map<string, number[]>(builds.map(b => [b, []]));
const toRef = new Map<string, [number[], number[]]>(builds.map(b => [b, [[], []]]));
for (const w of workloads) {
  const cells = builds.map(b => {
    const x = before.get(`${w}\t${b}`), y = after.get(`${w}\t${b}`);
    if (!x || !y) return '–';
    const r = value(y) / value(x);
    ratios.get(b)!.push(r);
    const rx = before.get(`${w}\t${ref}`), ry = after.get(`${w}\t${ref}`);
    if (rx && ry) {
      toRef.get(b)![0].push(value(x) / value(rx));
      toRef.get(b)![1].push(value(y) / value(ry));
    }
    return `${fmt(value(x))} → ${fmt(value(y))} (${r.toFixed(3)})`;
  });
  console.log(`| ${w} | ${cells.join(' | ')} |`);
}
console.log(`| **geomean after/before** | ${builds.map(b => `**${geo(ratios.get(b)!).toFixed(3)}**`).join(' | ')} |`);
console.log(`| **geomean ratio to ${ref}, before → after** | ${builds.map(b => `${geo(toRef.get(b)![0]).toFixed(3)} → ${geo(toRef.get(b)![1]).toFixed(3)}`).join(' | ')} |`);
