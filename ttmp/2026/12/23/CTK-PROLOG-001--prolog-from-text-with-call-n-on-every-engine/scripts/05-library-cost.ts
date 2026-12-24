// What the library costs: size and build time of the seven programs, before the prototype, with what they reach, and with
// the library in every program. The last two rows have all seven programs in one text.
import { optimize as optimizeNew, compile as compileNew, engines } from '../apps/prolog/src/index.ts';
import { PROGRAMS } from '../apps/prolog/bench/programs.mjs';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { load } from '../apps/prolog/test/reference.ts';
import { library, read } from './solve.ts';
const base = await import('../apps/prolog-base/src/index.ts');
const median = (xs: number[]) => xs.sort((a, b) => a - b)[xs.length >> 1];
const { Prolog } = globalThis as any;
const all = Object.values(PROGRAMS).map((x, i) => x.p.replace(/\b(app|select|member|range)\(/g, `$1${i}(`)).join('\n');
const rows: [string, string, string][] = Object.entries(PROGRAMS).map(([n, { p, q }]) => [n, p, q]);
rows.push(['all, ask nrev', all, 'nrev([1,2,3], R)'], ['all, ask G', all, 'G = nrev([1,2,3], R), G']);
for (const [name, p, q] of rows) {
  const { clauses } = read(p), goals = [new Prolog.Reader(q).query().term];
  const conj = (t: any): any[] => t.type === 'cmp' && t.name === ',' ? t.args.flatMap(conj) : [t];
  const flat = goals.flatMap(conj), any = [...flat, new Prolog.Reader('( true ; call(_) )').query().term];
  const versions: Record<string, () => any> = { main: () => base.compile(clauses, flat), reach: () => compileNew(clauses, flat, { library }), all: () => compileNew(clauses, any, { library }) };
  const out = [name.padEnd(14)];
  const times: Record<string, number[][]> = {}, last: Record<string, any> = {};
  for (let i = 0; i < 7; i++) for (const [v, f] of Object.entries(versions)) {
    if (name.startsWith('all, ask G') && v === 'main') continue;
    const t0 = performance.now(), c = f(), t1 = performance.now(); (v === 'main' ? base.optimize : optimizeNew)(c);
    const t2 = performance.now(), w = wasmBinary(c.program), t3 = performance.now();
    (times[v] ??= []).push([t1 - t0, t2 - t1, t3 - t2, t3 - t0]); last[v] = { c, w };
  }
  for (const v of Object.keys(last)) out.push(`${v}: ${last[v].c.program.ir.fns.length} fns ${last[v].w.length} B ${median(times[v].slice(2).map(t => t[3])).toFixed(0)} ms`);
  console.log(out.join(' | '));
}
