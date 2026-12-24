// Why is native tak slower since CTK-PROLOG-001? The machine code of both versions, compared function by function, and the
// cycles of both with tak/4 at each of the four places it can have inside a cache line of 64 bytes.
//   node --conditions=ctk-source --stack-size=4000 01-native-tak.ts [rounds]
import * as before from '../../../23/CTK-PROLOG-001--prolog-from-text-with-call-n-on-every-engine/sources/before/index.ts';
import * as now from '../../../../../../apps/prolog/src/index.ts';
import { PROGRAMS } from '../../../../../../apps/prolog/bench/programs.mjs';
import { load } from '../../../../../../apps/prolog/test/reference.ts';
import { assembleSo, buildHost, buildRuntime, compileToSo } from '../../../../../../packages/run/src/native/build.ts';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const rounds = Number(process.argv[2] ?? 20), dir = mkdtempSync(join(tmpdir(), 'tak-')), { p, q } = (PROGRAMS as any).tak, { clauses, goals } = load(p, q);
buildRuntime(dir);
const host = buildHost(dir), plain = clauses.map(c => ({ head: c.head, body: c.body }));
const made = Object.entries({ before, now } as Record<string, any>).map(([v, m]) => {
  const c = m.compile(plain, goals); m.optimize(c);
  const names: string[] = c.program.ir.fns.map((f: any) => f.name), so = join(dir, `${v}.so`), asm: string = (compileToSo(c.program, so, dir) as any).asm;
  // each function's text, with the functions' names in the place of their numbers
  const text = new Map(names.map((name, i) => {
    const from = asm.indexOf(`__ctkw_f${i}:`), to = asm.indexOf(`.size __ctkw_f${i},`);
    return [name, asm.slice(from, to).replace(/__ctkw_f(\d+)/g, (_, n) => `<${names[Number(n)]}>`)];
  }));
  const at = new Map(execFileSync('nm', [so], { encoding: 'utf8' }).split('\n').map(l => l.split(' ')).map(([a, , n]) => [n, parseInt(a, 16)]));
  return { v, names, asm, text, at };
});
console.log('| Function | Bytes of text | Same instructions | Address mod 64, before | now |\n|---|---:|---|---:|---:|');
const [a, b] = made;
for (const name of a.names) {
  const place = (m: typeof a) => m.at.get(`__ctkw_f${m.names.indexOf(name)}`)! % 64;
  console.log(`| \`${name}\` | ${a.text.get(name)!.length} | ${a.text.get(name) === b.text.get(name) ? 'yes' : 'NO'} | ${place(a)} | ${place(b)} |`);
}

// Cycles in user mode, which do not depend on the clock rate as the time does. The least of all rounds counts.
const hex = (s: string) => Buffer.from(s).toString('hex'), calls = 400, EVENTS = ['cycles:u', 'instructions:u', 'branch-misses:u', 'idq.mite_uops:u'];
const runs = [0, 16, 32, 48].flatMap(offset => made.map(m => {
  const i = m.names.indexOf('tak/4'), so = join(dir, `${m.v}-${offset}.so`), mark = `  .p2align 4\n__ctkw_f${i}:`;
  if (!m.asm.includes(mark)) throw Error('no alignment before tak/4');
  assembleSo(m.asm.replace(mark, `  .p2align 6\n${offset ? `  .skip ${offset}, 0x90\n` : ''}__ctkw_f${i}:`), so, dir);
  const place = Number('0x' + execFileSync('nm', [so], { encoding: 'utf8' }).split('\n').find(l => l.endsWith(` __ctkw_f${i}`))!.split(' ')[0]) % 64;
  if (place !== offset) throw Error(`tak/4 is at ${place}, not ${offset}`);
  return { v: m.v, offset, input: `instantiate 0 ${so}\ninvoke 0 ${hex('bench')} ${calls.toString(16)}\n`, least: EVENTS.map(() => Infinity) };
}));
for (let i = 0; i < rounds; i++) for (const k of runs.keys()) {
  const r = runs[(k + i) % runs.length], { stderr, stdout } = spawnSync('perf', ['stat', '-x,', '-e', EVENTS.join(), host], { input: r.input, encoding: 'utf8' });
  if (!/^ok\nok [0-9a-f]+\n$/.test(stdout)) throw Error(stdout + stderr);
  stderr.trim().split('\n').forEach((l, j) => { r.least[j] = Math.min(r.least[j], Number(l.split(',')[0])); });
}
const show = (x: number) => (x / calls / 1000).toFixed(x / calls < 5000 ? 2 : 0);
console.log(`\nThousands for one answer, the least of ${rounds} runs of ${calls} answers:\n\n| \`tak/4\` begins at | Version | ${EVENTS.join(' | ')} |\n|---:|---|${EVENTS.map(() => '---:').join('|')}|`);
for (const r of runs) console.log(`| ${r.offset} mod 64${r.offset === made.find(m => m.v === r.v)!.at.get('__ctkw_f' + made.find(m => m.v === r.v)!.names.indexOf('tak/4'))! % 64 ? ' (as built)' : ''} | ${r.v} | ${r.least.map(show).join(' | ')} |`);
rmSync(dir, { recursive: true, force: true });
