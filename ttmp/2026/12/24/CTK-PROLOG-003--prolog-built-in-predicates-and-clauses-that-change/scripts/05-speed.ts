// Do programs without built-in predicates pay for them? The seven programs with the app before this ticket (sources/before, commit
// 8bd2c17) and now.
//   node --conditions=ctk-source --stack-size=4000 05-speed.ts size
//   node --conditions=ctk-source --stack-size=4000 05-speed.ts time       for uu: gate/76-speed.ts
//   node --conditions=ctk-source --stack-size=4000 05-speed.ts count      instructions for one round, with perf: they do not depend on other work
// Machine code is built once for each version, so a difference of 3% can come from the place of a function in memory
// (CTK-PROLOG-002, scripts/01-native-tak.ts). WebAssembly: four processes for each version, for the same reason.
import * as before from '../sources/before/index.ts';
import * as now from '../../../../../../apps/prolog/src/index.ts';
import { PROGRAMS } from '../../../../../../apps/prolog/bench/programs.mjs';
import { load } from '../../../../../../apps/prolog/test/reference.ts';
import { buildHost, buildRuntime, compileToSo } from '../../../../../../packages/run/src/native/build.ts';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const VERSIONS: any[] = [before, now], [what = 'size', only, version] = process.argv.slice(2), names = Object.keys(PROGRAMS);
const made = (name: string, m: any) => {
  const { p, q, all } = (PROGRAMS as any)[name], { clauses, goals } = load(p, all ? q.replace(/\.$/, ', fail.') : q);
  const c = m.compile(clauses.map(({ head, body }) => ({ head, body })), goals); m.optimize(c);
  return c;
};
const row = (...cells: (string | number)[]) => console.log(`| ${cells.join(' | ')} |`), head = (...cells: string[]) => { row(...cells); console.log(`|---${'|---:'.repeat(cells.length - 1)}|`); };
const median = (xs: number[]) => { const k = xs.length >> 1; return xs.length % 2 ? xs[k] : (xs[k - 1] + xs[k]) / 2; };
const show = (engine: string, name: string, of: number[][]) => { for (const xs of of) xs.sort((a, b) => a - b); row(engine, name, ...of.map(xs => xs.map(x => x.toPrecision(3)).join(' ')), (median(of[1]) / median(of[0])).toFixed(3)); };

if (what === 'size') {
  head('Program', 'bytes of WebAssembly before', 'now');
  for (const name of names) row(name, ...VERSIONS.map(m => wasmBinary(made(name, m).program).length));
} else if (what === 'best') {                             // one version as WebAssembly: µs for one round, the best of 12
  const e = now.engines.wasm(made(only, VERSIONS[+version]).program, 0), time = (n: number) => { const t = performance.now(); e.bench(n); return performance.now() - t; };
  let n = 1;
  while (time(n) < 20) n *= 2;
  console.log(Math.min(...Array.from({ length: 12 }, () => time(n))) / n * 1000);
} else if (what === 'count') {
  const dir = mkdtempSync(join(tmpdir(), 'prolog-003-'));
  process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
  buildRuntime(dir);
  const host = buildHost(dir), ROUNDS: Record<string, number> = { nrev: 20000, tak: 60, qsort: 10000, queens: 100, deriv: 40000, zebra: 60, primes: 6000 };
  const instructions = (command: string, args: string[], input = '') => { const r = spawnSync('perf', ['stat', '-x', ',', '-e', 'instructions:u', command, ...args], { input, encoding: 'utf8' }), n = Number(r.stderr.split('\n').find(l => l.includes('instructions'))?.split(',')[0]); if (r.status || !n) throw Error(r.stderr + r.stdout); return n; };
  /** the difference between n and 3n rounds, the least of three */
  const perRound = (n: number, run: (n: number) => number) => { const least = (n: number) => Math.min(...[1, 2, 3].map(() => run(n))); return (least(3 * n) - least(n)) / (2 * n); };
  const line = (engine: string, name: string, [x, y]: number[]) => row(engine, name, x.toFixed(0), y.toFixed(0), (y / x).toFixed(3));
  head('Engine', 'Program', 'instructions before', 'now', 'now / before');
  for (const name of names) line('native', name, VERSIONS.map((m, i) => { const so = join(dir, `${name}-${i}.so`); compileToSo(made(name, m).program, so, dir); return perRound(ROUNDS[name], n => instructions(host, [], `instantiate 0 ${so}\ninvoke 0 ${Buffer.from('bench').toString('hex')} ${n.toString(16)}\n`)); }));
  for (const name of names) line('wasm', name, VERSIONS.map((_, i) => perRound(4 * ROUNDS[name], n => instructions(process.execPath, ['--conditions=ctk-source', '--stack-size=4000', '--no-liftoff', '--single-threaded', fileURLToPath(import.meta.url), 'rounds', name, String(i), String(n)]))));
} else if (what === 'rounds') {
  now.engines.wasm(made(only, VERSIONS[+version]).program, 0).bench(+process.argv[5]);
} else {
  const dir = mkdtempSync(join(tmpdir(), 'prolog-003-')), clean = () => rmSync(dir, { recursive: true, force: true });
  process.on('exit', clean);
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => process.exit(1));
  buildRuntime(dir);
  const host = buildHost(dir), hex = (s: string) => Buffer.from(s).toString('hex');
  console.log('µs for one round, the best of 12. WebAssembly: in four processes, and the middle of them against the middle before.\n');
  head('Engine', 'Program', 'before', 'now', 'now / before');
  for (const name of names) {
    const runs = VERSIONS.map((m, i) => { const so = join(dir, `${name}-${i}.so`); compileToSo(made(name, m).program, so, dir); return { so, best: Infinity }; });
    const time = (so: string, n: number) => { const t = performance.now(), { stdout, stderr } = spawnSync(host, { input: `instantiate 0 ${so}\ninvoke 0 ${hex('bench')} ${n.toString(16)}\n`, encoding: 'utf8' }); if (!/^ok\nok [0-9a-f]+\n$/.test(stdout)) throw Error(name + stdout + stderr); return performance.now() - t; };
    let n = 1;
    while (time(runs[0].so, n) < 40) n *= 2;
    const start = Math.min(...Array.from({ length: 20 }, () => time(runs[0].so, 0)));       // what the process takes to start
    for (let i = 0; i < 24; i++) { const r = runs[i % 2]; r.best = Math.min(r.best, (time(r.so, n) - start) / n * 1000); }
    show('native', name, runs.map(r => [r.best]));
  }
  for (const name of names) {
    const of: number[][] = [[], []];
    for (let i = 0; i < 8; i++) { const r = spawnSync(process.execPath, ['--conditions=ctk-source', '--stack-size=4000', fileURLToPath(import.meta.url), 'best', name, String(i % 2)], { encoding: 'utf8' }); if (r.status) throw Error(r.stderr); of[i % 2].push(Number(r.stdout)); }
    show('wasm', name, of);
  }
}
