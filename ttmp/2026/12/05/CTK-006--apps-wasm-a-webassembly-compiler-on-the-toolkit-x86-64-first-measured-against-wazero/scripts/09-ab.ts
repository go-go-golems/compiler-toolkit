// 09-ab.ts — alternating timings of several builds of the benchmarks (directories of <bench>.so, as for run.ts's
// --extra): R rounds, each timing every build once per benchmark, the builds' order reversed every other round, so
// that a drift of the machine's load hits all builds alike. Per benchmark: each build's minimum over the rounds (each
// round's time is bench-native's median of --runs calls; other processes only add time, so the minimum is the least
// disturbed round), and the ratio to the first build; then the geometric mean of the ratios, by minimum and by median.
// The driver and the benchmark sizes are those of apps/wasm/bench (run.ts).
//
//   node --conditions=ctk-source ttmp/.../scripts/09-ab.ts [--rounds 3] [--runs 5] [--only a,b] NAME=DIR NAME=DIR …
//
// Run it under the timing marker (~/.cache/ctk-timing.active) like any timing session.
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { benchmarks } from '../../../../../../apps/wasm/bench/benchmarks.ts';

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const rounds = Number(opt('--rounds', '3'));
const runs = opt('--runs', '5');
const only = argv.includes('--only') ? opt('--only', '').split(',') : null;
const builds = argv.filter((a, i) => a.includes('=') && !argv[i - 1]?.startsWith('--')).map(a => a.split('=') as [string, string]);
const driver = resolve(new URL('../../../../../../apps/wasm/bench/out/bench-native', import.meta.url).pathname);
const list = benchmarks.filter(b => !only || only.includes(b.name));

const times = new Map<string, Map<string, number[]>>(list.map(b => [b.name, new Map(builds.map(([n]) => [n, []]))]));
for (let r = 0; r < rounds; r++) {
  const order = r % 2 ? [...builds].reverse() : builds;
  for (const b of list)
    for (const [name, dir] of order) {
      const out = execFileSync(driver, [join(resolve(dir), `${b.name}.so`), String(b.n), '--runs', runs, '--warmup', '1', '--result', b.result, '--name', b.name, '--engine', name], { encoding: 'utf8' });
      const t = JSON.parse(out.trim().split('\n').pop()!) as { median_ns: number };
      times.get(b.name)!.get(name)!.push(t.median_ns / 1e6);
    }
}
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const ratios = new Map<string, number[]>(builds.map(([n]) => [n, []]));
const mratios = new Map<string, number[]>(builds.map(([n]) => [n, []]));
console.log(`${'benchmark'.padEnd(13)} ${builds.map(([n]) => n.padStart(16)).join(' ')}   (minimum ms over ${rounds} rounds; ratio to ${builds[0][0]})`);
for (const b of list) {
  const m = builds.map(([n]) => Math.min(...times.get(b.name)!.get(n)!));
  const md = builds.map(([n]) => median(times.get(b.name)!.get(n)!));
  builds.forEach(([n], i) => (ratios.get(n)!.push(m[i] / m[0]), mratios.get(n)!.push(md[i] / md[0])));
  console.log(`${b.name.padEnd(13)} ${m.map((x, i) => `${x.toFixed(0)} (${(x / m[0]).toFixed(2)})`.padStart(16)).join(' ')}   rounds: ${builds.map(([n]) => times.get(b.name)!.get(n)!.map(x => x.toFixed(0)).join('/')).join(' | ')}`);
}
const gm = (xs: number[]) => Math.exp(xs.reduce((s, x) => s + Math.log(x), 0) / xs.length);
console.log(`${'geomean (min)'.padEnd(13)} ${builds.map(([n]) => gm(ratios.get(n)!).toFixed(3).padStart(16)).join(' ')}`);
console.log(`${'geomean (med)'.padEnd(13)} ${builds.map(([n]) => gm(mratios.get(n)!).toFixed(3).padStart(16)).join(' ')}`);
