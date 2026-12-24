// What the seven programs pay for the collector and for errors that can be caught, although they need neither. The app before this
// ticket (sources/versions/before, commit 0fcee33), with the collector alone (sources/versions/gc, commit 4a5192a), and now.
//   node --conditions=ctk-source --stack-size=4000 16-before-and-after.ts size
//   node --conditions=ctk-source --stack-size=4000 16-before-and-after.ts native|wasm [program,…]   instructions, with perf
//   node --conditions=ctk-source --stack-size=4000 16-before-and-after.ts rv32                      cycles of the ESP32-P4's model
//   node --conditions=ctk-source --stack-size=4000 16-before-and-after.ts time [program,…]          for uu: gate/75-speed.ts
// time: before and now only. Machine code is built once for each version, so a difference of 3% can come from the place of a function in
// memory (01-native-tak.ts). WebAssembly: four processes for each version, because the time also depends on where the memory lies.
import * as before from '../sources/versions/before/index.ts';
import * as gc from '../sources/versions/gc/index.ts';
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

const VERSIONS: [string, any, object][] = [['before', before, {}], ['gc, option off', gc, { collect: false }], ['gc', gc, {}], ['now, option off', now, { collect: false }], ['now', now, {}]];
const [what = 'size', only, version, count] = process.argv.slice(2), programs = (Object.entries(PROGRAMS) as [string, { p: string; q: string; all?: boolean }][]).filter(([name]) => !only || only.split(',').includes(name));
const made = (name: string, [, m, o]: typeof VERSIONS[0], more: object = {}) => {
  const { p, q, all } = (PROGRAMS as any)[name], { clauses, goals } = load(p, all ? q.replace(/\.$/, ', fail.') : q);
  const c = m.compile(clauses.map(({ head, body }) => ({ head, body })), goals, { ...o, ...more }); m.optimize(c);
  return c;
};
const names = VERSIONS.map(([v]) => v), row = (...cells: (string | number)[]) => console.log(`| ${cells.join(' | ')} |`), head = (...cells: string[]) => { row(...cells); console.log(`|---${'|---:'.repeat(cells.length - 1)}|`); };
const against = (xs: number[]) => xs.map((x, i) => i ? `${(100 * (x / xs[0] - 1)).toFixed(1)}%` : x.toFixed(0)), hex = (s: string) => Buffer.from(s).toString('hex');
/** perf's count of the instructions of a process */
function instructions(command: string, args: string[], input = ''): number {
  const r = spawnSync('perf', ['stat', '-x', ',', '-e', 'instructions:u', command, ...args], { input, encoding: 'utf8' }), n = Number(r.stderr.split('\n').find(l => l.includes('instructions'))?.split(',')[0]);
  if (r.status || !n) throw Error(r.stderr + r.stdout);
  return n;
}
/** the instructions of one round: the difference between n and 3n rounds, least of three */
const perRound = (n: number, run: (n: number) => number) => { const least = (n: number) => Math.min(...[1, 2, 3].map(() => run(n))); return (least(3 * n) - least(n)) / (2 * n); };
const ROUNDS: Record<string, number> = { nrev: 80000, tak: 250, qsort: 40000, queens: 400, deriv: 160000, zebra: 250, primes: 24000 };

/** the program as a shared library */
const library = (name: string, v: typeof VERSIONS[0], dir: string): string => { const so = join(dir, `${name}-${names.indexOf(v[0])}.so`); compileToSo(made(name, v).program, so, dir); return so; };
const script = (so: string, n: number) => `instantiate 0 ${so}\ninvoke 0 ${hex('bench')} ${n.toString(16)}\n`;

if (what === 'size') {
  head('Program, bytes of WebAssembly', ...names);
  for (const [name] of programs) row(name, ...VERSIONS.map(v => wasmBinary(made(name, v).program).length));
} else if (what === 'rv32') {
  const { rv32Model } = await import('../../../../../../apps/prolog/src/rv32.ts');
  head('Program, cycles', ...names, 'bytes of code before', 'now');
  for (const [name] of programs) if (['nrev', 'qsort', 'deriv', 'primes'].includes(name)) {
    const all = VERSIONS.map(v => {
      const e = rv32Model(made(name, v, { heapBytes: 1 << 20, envBytes: 1 << 18, choiceBytes: 1 << 18, trailBytes: 1 << 18, sideBytes: 1 << 18 }).program); let cycles = 0;
      for (let i = 0; i < 3; i++) { const t = e.cycles(); e.start(); cycles = Math.round(e.cycles() - t); }                                   // the third run: the caches are filled
      return { cycles, bytes: e.codeBytes };
    });
    row(name, ...against(all.map(x => x.cycles)), all[0].bytes, all.at(-1)!.bytes);
  }
} else if (what === 'one') {                              // one version as WebAssembly, `count` rounds
  const e = now.engines.wasm(made(only, VERSIONS[+version]).program, 0);
  for (let i = +count; i > 0; i--) e.start();
} else if (what === 'best') {                             // the time of one version as WebAssembly: µs for one round, the best of 12
  const e = now.engines.wasm(made(only, VERSIONS[+version]).program, 0), time = (n: number) => { const t = performance.now(); e.bench(n); return performance.now() - t; };
  let n = 1;
  while (time(n) < 20) n *= 2;
  console.log(Math.min(...Array.from({ length: 12 }, () => time(n))) / n * 1000);
} else if (what === 'wasm') {
  head('Program, instructions', ...names);
  for (const [name] of programs) row(name, ...against(VERSIONS.map((_, v) => perRound(ROUNDS[name], n => instructions(process.execPath, ['--conditions=ctk-source', '--stack-size=4000', '--no-liftoff', '--single-threaded', fileURLToPath(import.meta.url), 'one', name, String(v), String(n)])))));
} else {
  const dir = mkdtempSync(join(tmpdir(), 'prolog-002-'));
  buildRuntime(dir);
  const host = buildHost(dir);
  if (what === 'native') {
    head('Program, instructions', ...names);
    for (const [name] of programs) row(name, ...against(VERSIONS.map(v => { const so = library(name, v, dir); return perRound(ROUNDS[name] >> 2, n => instructions(host, [], script(so, n))); })));
  } else {
    const TIMED = [VERSIONS[0], VERSIONS.at(-1)!], median = (xs: number[]) => { const k = xs.length >> 1; return xs.length % 2 ? xs[k] : (xs[k - 1] + xs[k]) / 2; };
    console.log('µs for one round, the best of 12. WebAssembly: in four processes, and the middle of them against the middle before.\n');
    head('Engine', 'Program', 'before', 'now', 'now / before');
    const show = (engine: string, name: string, of: number[][]) => { for (const xs of of) xs.sort((a, b) => a - b); row(engine, name, ...of.map(xs => xs.map(x => x.toPrecision(3)).join(' ')), (median(of[1]) / median(of[0])).toFixed(3)); };
    for (const [name] of programs) {
      const runs = TIMED.map(v => ({ so: library(name, v, dir), best: Infinity }));
      const time = (so: string, n: number) => { const t = performance.now(), { stdout, stderr } = spawnSync(host, { input: script(so, n), encoding: 'utf8' }); if (!/^ok\nok [0-9a-f]+\n$/.test(stdout)) throw Error(name + stdout + stderr); return performance.now() - t; };
      let n = 1;
      while (time(runs[0].so, n) < 40) n *= 2;
      const start = Math.min(...Array.from({ length: 20 }, () => time(runs[0].so, 0)));                                                          // what the process takes to start
      for (let i = 0; i < 24; i++) { const r = runs[i % 2]; r.best = Math.min(r.best, (time(r.so, n) - start) / n * 1000); }
      show('native', name, runs.map(r => [r.best]));
    }
    for (const [name] of programs) {
      const of: number[][] = [[], []];
      for (let i = 0; i < 8; i++) { const v = VERSIONS.indexOf(TIMED[i % 2]), r = spawnSync(process.execPath, ['--conditions=ctk-source', '--stack-size=4000', fileURLToPath(import.meta.url), 'best', name, String(v)], { encoding: 'utf8' }); if (r.status) throw Error(r.stderr); of[i % 2].push(Number(r.stdout)); }
      show('wasm', name, of);
    }
  }
  rmSync(dir, { recursive: true, force: true });
}
