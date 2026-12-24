// What a program pays that never removes a fact: the module of the app before this ticket, the plain one now, and the one
// with repairs. Size, time to make it, first evaluation, and 200 batches of one edge.
// From the repository root: node --expose-gc --conditions=ctk-source <this file> [folder with the source before the ticket]
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { RULES, edges, facts, median, ms, time } from '../../CTK-DATALOG-004--datalog-removing-facts-by-height/scripts/graphs.ts';
import type { Edge } from '../../CTK-DATALOG-004--datalog-removing-facts-by-height/scripts/graphs.ts';

const app = resolve(import.meta.dirname, '../../../../../../apps/datalog/src'), old = process.argv[2] && resolve(process.argv[2]);
const load = async (folder: string) => ({ ...await import(folder + '/index.ts'), ...await import(folder + '/mid.ts') }) as typeof import('../../../../../../apps/datalog/src/index.ts') & typeof import('../../../../../../apps/datalog/src/mid.ts');
const now = await load(app), modules: [string, typeof now, object][] = [...old && existsSync(old) ? [['before', await load(old), {}] as [string, typeof now, object]] : [], ['plain', now, {}], ['repairs', now, { repairs: true }]];
const weights = (list: readonly Edge[]) => list.map((e, i) => [...e, BigInt(1 + i * 7 % 20)] as const);
const programs: [string, string, readonly Edge[], (e: Edge, i: number) => readonly (string | bigint)[]][] = [
  ['paths 1000/2000', RULES.linear, edges(1000, 2000), e => e], ['pairs 200/400', RULES.pairs, edges(200, 400), e => e], ['odd and even 700/1400', RULES.both, edges(700, 1400), e => e],
  ['open nodes 20000/40000', 'reach(X) :- start(X). reach(Y) :- reach(X), edge(X,Y), not closed(Y).', edges(20000, 40000), e => e],
  ['distances 20000/100000', 'm(n0, min(0)) :- start(X). m(Y, min(C + W)) :- m(X, C), edge(X,Y,W).', edges(20000, 100000), (e, i) => weights([e])[0].with(2, BigInt(1 + i * 7 % 20))],
];
const rounds = 5;
for (const [name, rules, list, row] of programs) {
  const later = edges(1000, 2200, 5).slice(-200).map((e, i) => row(e, i)), first = facts(list.map(row)) + 'start(n0).\n';
  for (const [which, { datalog, open, withMid }, options] of modules) {
    const g = withMid(datalog.compiler(first + rules, s => s.input('closed', 1)), options), program = g.get('program');
    const lowered = g.get('mid'), bytes = wasmBinary(lowered.program).length, times: number[][] = [[], [], [], []];
    for (let k = 0; k < rounds; k++) {
      globalThis.gc?.();
      times[0].push(time(() => wasmBinary(withMid(g, options).set('strategy', datalog.strategies[k % 2 ? 'indexed' : 'delta']).get('mid').program)));
      const db = open(lowered);
      times[1].push(db.report.ms);
      let t = 0;
      times[3].push(time(() => { for (const e of later) { db.apply(b => b.insert('edge', ...e)); t += db.report.ms; } }));
      times[2].push(t);
    }
    console.log(name.padEnd(24), which.padEnd(8), `${lowered.program.module.funcs.length} functions, ${bytes} bytes, ${(lowered.bytes / 2 ** 20).toFixed(0)} MB of memory, made in ${ms(median(times[0]))} ms | first ${ms(median(times[1]))} ms | 200 edges ${ms(median(times[2]))} ms, ${ms(median(times[3]))} with the host`);
  }
}
