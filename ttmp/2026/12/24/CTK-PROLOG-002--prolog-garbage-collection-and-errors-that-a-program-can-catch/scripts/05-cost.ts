// What the seven programs pay for the collector and for errors that can be caught, although they need neither. In the copy
// that 00-prototype.sh makes:
//   node --conditions=ctk-source --stack-size=4000 p7/05-cost.ts native [rounds] [program,…]    cycles of machine code
//   node --conditions=ctk-source --stack-size=4000 p7/05-cost.ts wasm [rounds] [program,…]      time of WebAssembly
// native: the place of a function in a cache line changes the cycles by some percent (01-native-tak.ts). So each version is
// built four times, with all code moved by 0, 16, 32 and 48 bytes, and the least and the greatest of the four are shown.
import * as base from '../apps/prolog-base/src/index.ts';
import * as proto from '../apps/prolog/src/index.ts';
import { PROGRAMS } from '../apps/prolog/bench/programs.mjs';
import { load } from '../apps/prolog/test/reference.ts';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { instantiateWeb } from '@go-go-golems/ctk-run/web';
import { assembleSo, buildHost, buildRuntime, compileToSo } from '../packages/run/src/native/build.ts';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [engine = 'native', rounds = '8', only] = process.argv.slice(2);
const versions: [string, any, object][] = [['before', base, {}], ['no collector', proto, { collect: false }], ['collector', proto, {}]];
const programs = (Object.entries(PROGRAMS) as [string, { p: string; q: string; all?: boolean }][]).filter(([n]) => !only || only.split(',').includes(n)).map(([name, { p, q, all }]) => {
  const { clauses, goals } = load(p, all ? q.replace(/\.$/, ', fail.') : q), plain = clauses.map(c => ({ head: c.head, body: c.body }));
  return { name, made: versions.map(([v, m, o]) => { const c = m.compile(plain, goals, o); m.optimize(c); return { v, c }; }) };
});
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1];
if (engine === 'native') {
  const dir = mkdtempSync(join(tmpdir(), 'cost-')), hex = (s: string) => Buffer.from(s).toString('hex');
  buildRuntime(dir);
  const host = buildHost(dir);
  console.log('| Program | Version | Instructions | Cycles, four layouts | Cycles against before, least / least | greatest / greatest |\n|---|---|---:|---:|---:|---:|');
  for (const { name, made } of programs) {
    const runs = made.flatMap(({ v, c }) => {
      const asm: string = (compileToSo(c.program, join(dir, 'a.so'), dir) as any).asm, first = asm.indexOf('  .p2align 4\n__ctkw_f0:');
      if (first < 0) throw Error('no first function');
      return [0, 16, 32, 48].map(offset => {
        const so = join(dir, `${name}-${v.replace(' ', '')}-${offset}.so`);
        assembleSo(`${asm.slice(0, first)}  .p2align 6\n${offset ? `  .skip ${offset}, 0x90\n` : ''}${asm.slice(first)}`, so, dir);
        return { v, so, cycles: Infinity, instructions: Infinity };
      });
    });
    const measure = (r: typeof runs[0], n: number) => {
      const { stderr, stdout } = spawnSync('perf', ['stat', '-x,', '-e', 'cycles:u,instructions:u', host], { input: `instantiate 0 ${r.so}\ninvoke 0 ${hex('bench')} ${n.toString(16)}\n`, encoding: 'utf8' });
      if (!/^ok\nok [0-9a-f]+\n$/.test(stdout)) throw Error(name + ' ' + r.v + stdout + stderr);
      return stderr.trim().split('\n').map(l => Number(l.split(',')[0]));
    };
    const [c1] = measure(runs[0], 64), n = Math.max(1, Math.round(64 * 2e8 / c1));
    for (let i = 0; i < +rounds; i++) for (const k of runs.keys()) { const r = runs[(k + i) % runs.length], [c, x] = measure(r, n); r.cycles = Math.min(r.cycles, c); r.instructions = Math.min(r.instructions, x); }
    const of = (v: string) => runs.filter(r => r.v === v).map(r => r.cycles / n).sort((a, b) => a - b), b = of('before');
    for (const [v] of versions) { const cs = of(v); console.log(`| ${name} | ${v} | ${Math.round(runs.find(r => r.v === v)!.instructions / n)} | ${cs.map(Math.round).join(' ')} | ${(cs[0] / b[0]).toFixed(3)} | ${(cs[3] / b[3]).toFixed(3)} |`); }
  }
  rmSync(dir, { recursive: true, force: true });
} else {
  console.log('| Program | Before, µs | No collector | Collector | Collector / before, best | middle |\n|---|---:|---:|---:|---:|---:|');
  for (const { name, made } of programs) {
    const runs = [0, 1, 2].flatMap(() => made.map(({ v, c }) => { const { exports } = instantiateWeb(wasmBinary(c.program)) as { exports: any }; return { v, bench: exports.bench as (n: number) => number, best: Infinity }; }));
    let n = 1; const time = (r: typeof runs[0]) => { const t = performance.now(); r.bench(n); return performance.now() - t; };
    while (time(runs[0]) < 15) n *= 2;
    for (let i = 0; i < +rounds; i++) for (const k of runs.keys()) { const r = runs[(k + i) % runs.length]; r.best = Math.min(r.best, time(r) / n * 1000); }
    const of = (v: string) => runs.filter(r => r.v === v).map(r => r.best).sort((a, b) => a - b), show = (xs: number[]) => xs.map(x => x.toPrecision(3)).join(' '), [a, b, c] = versions.map(([v]) => of(v));
    console.log(`| ${name} | ${show(a)} | ${show(b)} | ${show(c)} | ${(c[0] / a[0]).toFixed(3)} | ${(median(c) / median(a)).toFixed(3)} |`);
  }
}
