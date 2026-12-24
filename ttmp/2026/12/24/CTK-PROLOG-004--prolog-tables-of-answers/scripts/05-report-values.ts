// The memory contents and counts in the report, printed by the compiled programs.
//   node --conditions=ctk-source --stack-size=4000 05-report-values.ts
import { engines, prolog, solutions } from '../../../../../../apps/prolog/src/index.ts';
import type { Compiled, Engine } from '../../../../../../apps/prolog/src/index.ts';
import { TABLES } from '../../../../../../apps/prolog/src/machine.ts';
import { ROW, TABLE, WAIT } from '../../../../../../apps/prolog/src/tables.ts';
import { REC } from '../../../../../../apps/prolog/src/store.ts';
import { tablesOf } from '../../../../../../apps/prolog/test/tables.ts';

const compile = (text: string, query: string) => { const c = prolog.open(text, { compile: { heapBytes: 1 << 20, storeBytes: 1 << 22 } }).compile(query); return { c, e: engines.wasm(c.program, c.at.end) }; };
const words = (c: Compiled, e: Engine) => { const m = e.memory(); return { word: (a: number) => m.getInt32(a, true), its: (n: keyof typeof TABLES) => m.getInt32(c.at.tables + TABLES[n], true) }; };
const LINKS = 'edge(a, b). edge(b, c). edge(c, a).\n';

console.log('1. One question on a circle of three nodes. write/1 pauses the run each time that the waiting goal has got a row and followed an edge.\n');
{
  const { c, e } = compile(`:- table path/2.\npath(X, Y) :- edge(X, Y).\npath(X, Y) :- path(X, Z), edge(Z, Y), write(Z-Y).\n${LINKS}`, 'path(a, Q)');
  for (let more = e.start(), i = 0; more; more = more === 3 ? e.resume!() : e.redo(), i++) {
    const { word, its } = words(c, e), [t] = tablesOf(c, e).tables;
    console.log(more === 3 ? 'pause' : 'answer', `${t.goal}, ${t.state}: rows ${t.rows.join(' ')}; ${t.waiting} waiting`);
    if (i === 1) {
      const x = its('open'), row = (r: number) => `${r}: hash ${(word(r + ROW.hash) >>> 0).toString(16)} next ${word(r + ROW.next)} cell ${(word(r + ROW.cells) >>> 0).toString(16)}`;
      console.log(`  table at ${x}, ${word(x + REC.size) & ~1} bytes: ${Object.entries(TABLE).filter(([, o]) => o >= 16).map(([n, o]) => `${n} ${word(x + o)}`).join(', ')}`);
      for (let r = word(x + TABLE.first); r; r = word(r + ROW.next)) console.log('  row at', row(r));
      const w = word(x + TABLE.waiting), end = w + (word(w + REC.size) & ~1);
      console.log(`  waiting goal at ${w}, ${end - w} bytes: next ${word(w + WAIT.next)}, cursor ${word(w + WAIT.cursor)}, into ${word(w + WAIT.into)}, cells ${Array.from({ length: (end - w - WAIT.cells) / 4 }, (_, i) => (word(w + WAIT.cells + 4 * i) >>> 0).toString(16)).join(' ')}`);
    }
  }
}
console.log('\n2. A circle of n nodes, one question path(0, _).\n\n| form | n | tables | goals that waited | rows handed over | goals brought back | goals looked at | bytes at the end |\n|---|---:|---:|---:|---:|---:|---:|---:|');
for (const [form, rule] of [['path, edge', 'path(N, X, Z), edge(N, Z, Y)'], ['edge, path', 'edge(N, X, Z), path(N, Z, Y)'], ['path, path', 'path(N, X, Z), path(N, Z, Y)']]) for (const n of [4, 8, 16, 32, 64]) {
  const { c, e } = compile(`:- table path/3.\nedge(N, X, Y) :- Y is (X + 1) mod N.\npath(N, X, Y) :- edge(N, X, Y).\npath(N, X, Y) :- ${rule}.`, `path(${n}, 0, _), fail`);
  e.start();
  const { tables, waits, handed, brought, steps, used } = tablesOf(c, e);
  console.log(`| ${form} | ${n} | ${tables.length} | ${waits} | ${handed} | ${brought} | ${steps} | ${used} |`);
}
console.log('\n3. The order in which tables are asked on the circle a, b, c with `edge(X, Z), path(Z, Y)`: each pause is a row that a goal has got.\n');
{
  const { c, e } = compile(`:- table path/2.\npath(X, Y) :- edge(X, Y).\npath(X, Y) :- edge(X, Z), path(Z, Y), write(X-Z-Y).\n${LINKS}`, 'path(a, _), fail');
  const seen: string[] = [];
  for (const _ of solutions(c, e, (_, t) => { const now = tablesOf(c, e); seen.push(`${JSON.stringify(t.type === 'cmp' ? t.args.map(a => 'args' in a ? a.args.map(x => 'value' in x ? x.value : '?').join('-') : 'value' in a ? a.value : '?').join('-') : '')}  ${now.tables.map(x => `${x.goal}: ${x.rows.join(' ') || '(none)'}`).join('; ')}`); return true; })) void _;
  console.log(seen.join('\n'));
}
console.log('\n4. What is refused.\n');
for (const [text, query] of [
  [':- table win/1.\nwin(X) :- move(X, Y), \\+ win(Y).\nmove(a, b). move(b, a).', 'win(a)'],
  [':- table win/1.\nwin(X) :- move(X, Y), \\+ win(Y).\nmove(a, b). move(b, a). move(b, c).', 'win(X)'],
  [':- table p/1.\np(X) :- p(X), !.\np(1).', 'p(X)']]) {
  let out: string;
  try { out = prolog.open(text).query(query).all().map(String).join(' ; '); } catch (error) { out = (error as Error).message; }
  console.log(`${text.split('\n').slice(1).join(' ')}   ?- ${query}.   ${out}`);
}
