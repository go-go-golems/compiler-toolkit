// The small program of the project report, on the finished code: every value that the report prints for it.
//   node --conditions=ctk-source --stack-size=4000 15-report-values.ts > ../sources/07-report-values.txt
import { engines, naming, optimize, prolog, readProgram, solutions, trace, Uncaught, writeCanonical, writeq } from '../../../../../../apps/prolog/src/index.ts';
import type { Compiled, Engine, Term } from '../../../../../../apps/prolog/src/index.ts';
import { rv32, rv32Model } from '../../../../../../apps/prolog/src/rv32.ts';
import { analyse, plain } from '../../../../../../apps/prolog/src/clauses.ts';
import { link } from '../../../../../../apps/prolog/src/link.ts';
import { conjuncts, readGoal, tokenize } from '../../../../../../apps/prolog/src/reader.ts';
import { SYM } from '../../../../../../apps/prolog/src/goals.ts';
import { Prolog } from '../../../../../../apps/prolog/test/reference.ts';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';

const TEXT = ':- op(700, xfx, likes).\nann likes tea.\nbob likes milk.\nbob likes tea.\nfirst(G, X) :- ( call(G, X), ! ; X = none ).', FIRST = 'first(likes(bob), X)';
const title = (s: string) => console.log('\n== ' + s), program = prolog.open(TEXT), source = readProgram(TEXT);
const canonical = (t: Term) => writeCanonical(t, { name: v => v.name }), clause = (c: { head: Term; body: readonly Term[] }) => canonical(c.head) + (c.body.length ? ' :- ' + c.body.map(canonical).join(', ') : '') + '.';

title('the program'); console.log(TEXT);
title('tokens of the last line'); { const line = TEXT.split('\n').at(-1)!, ts = tokenize(line); console.log(ts.length, 'with the end mark:', ts.map(t => t.text).join(' ')); }
title('clauses without operators'); for (const c of source.clauses) console.log(`${c.at!.line}:${c.at!.column}`, clause(c));
title('first/2 without control constructs'); { const out: any[] = [], c = source.clauses.at(-1)!, own = { head: c.head, body: plain(c.body, out, () => '$or1') }; for (const x of [own, ...out]) { const r = analyse(x, 0); console.log(clause(x), '| calls after which something is left:', r.chunks.length - 1, '| words of the environment without its two links:', Math.max(r.size, 0)); } }

const small = { heapBytes: 1 << 20, envBytes: 1 << 18, choiceBytes: 1 << 18, trailBytes: 1 << 17 };
const build = (goal: string, trace = 0, areas = {}) => prolog.open(TEXT, { compile: { ...areas, trace } }).compile(goal);
/** the words of an area, with their meaning */
function words(c: Compiled, e: Engine, name: 'heap' | 'choice' | 'env' | 'trail', n: number) {
  const { at, symbols: { names }, names: { slots } } = c, dv = e.memory();
  const where = (a: number) => { for (const k of ['trail', 'log', 'choice', 'env', 'heap'] as const) if (a >= at[k]) return `${k} ${(a - at[k]) / 4}`; return `address ${a}`; };
  for (let i = 0; i < n; i++) {
    const x = dv.getInt32(at[name] + 4 * i, true), tag = x & 3, low = x & 15;
    const is = low === 3 ? `atom ${names[x >>> 4]?.name}` : low === 7 ? `integer ${x >> 4}` : low === 11 ? `functor ${names[x >>> 12]?.name}/${x >>> 4 & 255}` : tag === 1 ? `STR ${where(x - 1)}` : tag === 2 ? `LIS ${where(x - 2)}` : x >= at.heap ? (name === 'heap' ? `REF ${where(x)}` : where(x)) : '';
    console.log(String(i).padStart(4), String(x).padStart(9), is + (slots[x] && name !== 'heap' ? `${is && ', or '}slot ${slots[x]}` : ''));
  }
}
const showTrace = (c: Compiled, e: Engine) => { for (const r of trace(c, e)) console.log(`${r.name.padEnd(18)} E ${String(r.e).padEnd(3)} CP ${r.cp.padEnd(12)} B ${String(r.b).padEnd(3)} trail ${String(r.tr).padEnd(2)} H ${r.h}`); };

title(`areas with the default sizes, ?- ${FIRST}`); { const { at } = program.compile(FIRST); console.log(Object.entries(at).map(([k, v]) => `${k} ${v}`).join('  ')); }
title('areas with the default sizes, ?- Who likes tea'); { const { at } = program.compile('Who likes tea'); console.log(Object.entries(at).map(([k, v]) => `${k} ${v}`).join('  ')); }

title('?- Who likes tea: two answers and the end');
{ const c = build('Who likes tea', 100), e = engines.wasm(c.program, c.at.end); for (let r = e.start(), n = 1; ; r = e.redo(), n++) { console.log(`result ${r}`); showTrace(c, e); if (r === 1) { words(c, e, 'heap', e.heap() / 4); words(c, e, 'trail', 1); } if (n === 1) words(c, e, 'choice', 14); if (r !== 1) break; } }

title(`?- ${FIRST}: calls and memory`);
{
  const c = build(FIRST, 100), e = engines.wasm(c.program, c.at.end); console.log(`result ${e.start()}`); showTrace(c, e);
  console.log('heap'); words(c, e, 'heap', e.heap() / 4);
  console.log('choice points: the words that were written'); words(c, e, 'choice', 23);
  console.log('environments'); words(c, e, 'env', 6);
  console.log('trail'); words(c, e, 'trail', 1);
  console.log('areas', Object.entries(c.at).map(([k, v]) => `${k} ${v}`).join('  '), '| result of redo', e.redo());
}
title('goals as `$body` leaves them, read after the first result: the cell at the heap top with which call/1 was entered');
for (const goal of [FIRST, 'C = !, call((likes(bob, X), C))', 'call((likes(bob, X), C = !, C))', 'call((likes(bob, X), C))', 'call((likes(bob, X), fail, 1))']) {
  const c = build(goal, 100), e = engines.wasm(c.program, c.at.end), result = e.start(), { h } = trace(c, e).find(r => r.name === 'call/1')!;
  console.log(`?- ${goal.padEnd(36)} result ${result}  goal ${writeq(c.symbols.read(e.memory(), c.at.heap + 4 * h), { operators: source.operators, name: naming() })}`);
}
title('rows of the symbol table with the default sizes');
{
  const c = program.compile(FIRST), e = engines.wasm(c.program, c.at.end), dv = e.memory(), { names } = c.symbols, row = (n: number) => c.at.symbols + SYM.size * n, by = (a: number) => a ? `${names[(a - c.at.symbols) / 16].name}/${names[(a - c.at.symbols) / 16].arity}` : '-';
  console.log(names.length, 'rows'); names.forEach(({ name, arity }, n) => { const [slot, own, next, cell] = [0, 4, 8, 12].map(o => dv.getInt32(row(n) + o, true)); if (['likes', 'bob', 'none', 'first', 'call'].includes(name)) console.log(`${String(n).padStart(3)} ${`${name}/${arity}`.padEnd(8)} at ${row(n)}  slot ${slot} ${c.names.slots[slot]}  name ${own}  next ${next} ${by(next)}  cell ${cell}`); });
}
title('an error: ?- first(hates(bob), X)');
{ const c = build('first(hates(bob), X)', 100), e = engines.wasm(c.program, c.at.end); console.log(`result ${e.start()}, then ${e.redo()}, and ${e.start()} from the start`); e.start(); showTrace(c, e); const dv = e.memory(), x = dv.getInt32(c.at.error, true); console.log(`the word at ${c.at.error}: ${x}, the term ${writeq(c.symbols.read(dv, x), { name: naming() })}`); }

title('what is compiled');
for (const goal of ['Who likes tea', 'likes(bob, X)', FIRST]) { const c = program.compile(goal), { predicates, callable, unknown } = link(source.clauses, conjuncts(readGoal(goal, source))), before = c.program.ir.fns.length; optimize(c); console.log(`?- ${goal}: ${predicates.size} predicates [${[...predicates.keys()].join('  ')}], callable as terms [${[...callable].join('  ')}], unknown [${[...unknown]}], ${before} functions, ${c.program.ir.fns.length} after the optimizer, ${wasmBinary(c.program).length} bytes of Wasm\n   ${c.program.ir.fns.map(f => f.name).join('  |  ')}`); }

title('outcomes on four engines, and of the textbook\'s system');
const reference = Prolog.runner();
for (const goal of ['Who likes tea', FIRST, 'first(likes(ann), X)', 'first(likes(cid), X)', 'first(hates(bob), X)', 'first(G, X)', 'call((likes(bob, X), !))', 'G = (likes(bob, X), !), G', 'C = !, call((likes(bob, X), C))', 'call((likes(bob, X), C = !, C))', 'likes(bob, X), C = !, C',
  'call((likes(bob, X), fail, 1))', 'C = 1, call((likes(bob, X), C))', 'call((likes(bob, X), C))', 'call((fail, C))', 'X = 1 ; throw(done) ; X = 2']) {
  const outcome = (engine: any) => { const out: string[] = []; try { for (const a of prolog.open(TEXT, { engine, compile: small }).query(goal)) out.push(String(a)); } catch (x) { if (!(x instanceof Uncaught)) throw x; out.push(x.message.replace('uncaught ', '')); } return out.join(' ; ') || 'no'; };
  const all = ['mid', 'wasm', 'native', rv32].map(outcome); console.log(`?- ${goal}\n     ${new Set(all).size === 1 ? all[0] : all.join(' <> ')}\n     textbook: ${reference(TEXT, goal)}`);
}
title('the same without the cut'); console.log(prolog.open(TEXT.replace('call(G, X), !', 'call(G, X)')).query(FIRST).all().join(' ; '));
title(`?- ${FIRST} on the model of the ESP32-P4`);
{ const c = build(FIRST, 0, small); optimize(c); const e = rv32Model(c.program), times: number[] = []; for (let i = 0; i < 3; i++) { const before = e.cycles(); e.start(); times.push(Math.round(e.cycles() - before)); } console.log(`cycles of three runs ${times.join(', ')}; ${e.codeBytes} bytes of code; the answer ${writeq([...solutions(c, e)][0][0])}`); }
