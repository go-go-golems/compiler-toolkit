// The examples of the design guide: the whole memory before, during and after one collection; the copy of a
// term; and the choice points and environments while catch/3 runs.
//   node --conditions=ctk-source --stack-size=4000 scripts/08-example.ts
import { answers, compile, engines, readGoal, readProgram, trace, Uncaught, writeq } from '../../../../../../apps/prolog/src/index.ts';
import type { Compiled } from '../../../../../../apps/prolog/src/index.ts';
import { conjuncts } from '../../../../../../apps/prolog/src/reader.ts';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { instantiateWeb } from '@go-go-golems/ctk-run/web';

const small = { heapBytes: 65536 * 3, envBytes: 65536 * 2, choiceBytes: 65536 * 2, sideBytes: 65536 * 2, symbolBytes: 65536 };
const make = (p: string, q: string, options: object) => compile(readProgram(p).clauses, conjuncts(readGoal(q)) as any, { ...small, ...options });
const title = (s: string) => console.log('\n== ' + s);
/** a word with its meaning */
function meaning(c: Compiled, x: number): string {
  const { at, symbols: { names } } = c, low = x & 15, tag = x & 3;
  const where = (a: number) => { for (const k of ['trail', 'sides', 'choice', 'env', 'heap'] as const) if (a >= at[k]) return `${k} ${(a - at[k]) / 4}`; return `${a}`; };
  if (x === 0x7ffffffc) return 'overwritten';
  if (low === 3) return `atom ${names[x >>> 4]?.name}`;
  if (low === 7) return `integer ${x >> 4}`;
  if (low === 11) return `functor ${names[x >>> 12]?.name}/${x >>> 4 & 255}`;
  return tag === 1 ? `STR ${where(x - 1)}` : tag === 2 ? `LIS ${where(x - 2)}` : x >= at.heap ? `REF ${where(x)}` : `slot ${x} ${c.names.slots[x]}`;
}
const area = (c: Compiled, m: DataView, name: 'heap' | 'env' | 'choice' | 'trail' | 'sides', from: number, n: number, marks = false) => {
  for (let i = from; i < from + n; i++) {
    const x = m.getInt32(c.at[name] + 4 * i, true), bit = marks ? (m.getInt32(c.at.bits + 4 * (i >> 5), true) >>> (i & 31) & 1 ? ' * ' : '   ') : '';
    console.log(`  ${name} ${String(i).padStart(3)}${bit} ${String(x).padStart(10)}  ${meaning(c, x)}`);
  }
};

title('one collection');
const PROGRAM = 'go(Z) :- swap(p(1, 2), X), swap(X, Y), pick(Y, _, Z).\nswap(p(A, B), p(B, A)).\npick(Y, K, Z) :- K = tried(Y), Z = r(V), step, end(Y, V).\npick(_, K, Z) :- K = none, Z = K.\nstep.\nend(Y, Y).';
{
  console.log(PROGRAM, '\n?- go(Z).');
  const c = make(PROGRAM, 'go(Z)', { first: 15, watch: true }), { at } = c, slots = c.names.slots;
  console.log(Object.entries(at).filter(([, v]) => v > 4096).map(([k, v]) => `${k} ${v}`).join('  '));
  let k = 0, top = 0;
  const watch = (phase: number, n: number, e: number, cp: number, b: number, tr: number) => {
    const m = new DataView(x.exports.memory.buffer);
    if (phase === 0) { k++; top = x.exports.heap() / 4; }
    if (cp !== slots.findIndex(s => s.startsWith('pick/3 1.1'))) return 0;
    console.log(`\ncollection ${k}, ${['before', 'after marking and the trail', 'after it'][phase]}: arguments ${n}  H heap ${x.exports.heap() / 4}  E env ${(e - at.env) / 4}  CP ${slots[cp]}  B choice ${(b - at.choice) / 4}  TR trail ${(tr - at.trail) / 4}`);
    area(c, m, 'heap', 0, phase === 2 ? x.exports.heap() / 4 : top, phase === 1);
    if (phase === 1) { console.log(`  the word of bits: ${(m.getInt32(at.bits, true) >>> 0).toString(2)}`); area(c, m, 'trail', 0, 3); }
    else { area(c, m, 'env', 0, (e - at.env) / 4 + 2); area(c, m, 'choice', 0, (b - at.choice) / 4 + 6); area(c, m, 'trail', 0, (tr - at.trail) / 4); }
    if (phase === 1) console.log('  choice points: TR', m.getInt32(b + 12, true));
    return 0;
  };
  const x = instantiateWeb(wasmBinary(c.program), { prolog: { watch } }) as { exports: any };
  const e = { start: x.exports.start, redo: x.exports.redo, heap: x.exports.heap, bench: x.exports.bench, memory: () => new DataView(x.exports.memory.buffer), close() {} };
  console.log('\nanswers', answers(c, e, 9).map(ts => ts.map(t => writeq(t)).join(', ')).join(' ; '));
  const m = e.memory();
  title('the table of live words of this program');
  slots.forEach((name, slot) => { const at0 = m.getInt32(at.info + 4 * slot, true); if (!at0) return console.log(`  slot ${String(slot).padStart(2)}  no record                         ${name}`); const words: number[] = []; for (let q = at0; words.push(m.getInt32(q, true)), words.length === 1 || words.at(-1) !== 0; q += 4); console.log(`  slot ${String(slot).padStart(2)}  record at ${at0}  [${words.join(', ')}]  ${name}`); });
}

title('the copy of a term that is shared and contains itself: ?- L = [V, f(V, T), f(V, T)], T = g(T), findall(L, true, [_])');
{
  const c = make('t :- L = [V, S, S], S = f(V, T), T = g(T), findall(L, u, _). u.', 't', {}), e = engines.wasm(c.program, c.at.end);
  console.log('answers', answers(c, e, 1).length);
  const m = e.memory(); let top = 2;                                    // behind the two words for the program itself
  while (m.getInt32(c.at.sides + 4 * top, true)) top++;
  area(c, m, 'sides', 2, top - 2);
}

title('catch/3: the calls, the newest environment, the newest choice point');
for (const [p, q] of [
  ['m(1). m(2). late(X) :- X > 1, throw(late).', 'catch(m(X), E, true), late(X)'],
  ['m(1). m(2). bad(2) :- throw(oops). bad(1).', 'catch((m(X), bad(X), X > 1), E, true)'],
  ['one(1).', 'catch(one(X), E, true), throw(late)'],
  ['m(1). m(2).', 'catch(m(X), _, true), !, throw(late)'],
] as const) {
  const c = make(p, q, { trace: 200 }), e = engines.wasm(c.program, c.at.end);
  console.log(`\n${p}\n?- ${q}`);
  let out: string; try { out = answers(c, e, 9).map(ts => ts.map(t => writeq(t)).join(', ')).join(' ; '); } catch (x) { out = 'error ' + writeq((x as Uncaught).term); }
  console.log(out);
  for (const r of trace(c, e)) console.log(`  ${r.name.padEnd(28)} E ${String(r.e).padEnd(3)} CP ${r.cp.padEnd(14)} B ${String(r.b).padEnd(3)} trail ${String(r.tr).padEnd(2)} H ${r.h}`);
}

title('the area behind a call: how many bytes the areas have with the default sizes');
{ const { at } = compile(readProgram(PROGRAM).clauses, conjuncts(readGoal('go(Z)')) as any); console.log(Object.entries(at).filter(([, v]) => v > 4096).map(([k, v]) => `${k} ${v}`).join('  ')); }
