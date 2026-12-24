// The store and the readers of small queries at their first answer, for the report.
//   node --conditions=ctk-source --stack-size=4000 35-report-values.ts
import { engines, prolog, solutions, writeq } from '../../../../../../apps/prolog/src/index.ts';
import type { Compiled, Engine } from '../../../../../../apps/prolog/src/index.ts';
import { PROC, READER, REC, STORE } from '../../../../../../apps/prolog/src/store.ts';
import { contents } from '../../../../../../apps/prolog/test/store.ts';

const small = { heapBytes: 1 << 20, envBytes: 1 << 18, choiceBytes: 1 << 18, sideBytes: 1 << 18, storeBytes: 1 << 16 };
function show({ at, symbols }: Compiled, e: Engine) {
  const dv = e.memory(), word = (a: number) => dv.getInt32(a, true), long = (a: number) => dv.getBigUint64(a, true), when = (a: number) => long(a) === 2n ** 64n - 1n ? '-' : String(long(a));
  const end = at.readers - 8, name = (proc: number) => { const n = symbols.names[(proc - at.procs) / PROC.size]; return `${n.name}/${n.arity}`; };
  console.log(`  changes so far: ${long(at.store + STORE.now)}`);
  for (let x = at.store + STORE.blocks; x < end; x += word(x) & ~1)
    if (word(x) & 1) console.log(`  store + ${String(x - at.store).padEnd(5)} ${String(word(x) & ~1).padStart(4)} bytes  ${name(word(x + REC.proc))} ${writeq(symbols.read(dv, x + REC.copy)).padEnd(12)} born ${when(x + REC.born)}  died ${when(x + REC.died)}  first argument ${word(x + REC.key)}`);
    else console.log(`  store + ${String(x - at.store).padEnd(5)} ${String(word(x)).padStart(4)} bytes  free`);
  for (let r = at.readers, i = 0; r < word(at.store + STORE.readers); r += READER.size, i++) {
    const waits = [];
    for (let x = word(r + READER.waiting); x; x = word(x + REC.wait)) waits.push(writeq(symbols.read(dv, x + REC.copy)));
    console.log(`  reader ${i}: ${name(word(r + READER.proc))}, began at ${long(r)}; waiting for its end: ${waits.join(', ') || 'nothing'}`);
  }
}
const P = ':- dynamic(p/1).\np(1). p(2). p(3).';
for (const goal of ['p(X), assertz(p(4))', 'p(X), assertz(p(4)), p(Y), retract(p(2)), retract(p(4))', 'p(X), assertz(p(4)), once(p(Y)), retract(p(2)), retract(p(4))', 'once(p(X)), retract(p(1)), retract(p(2)), retract(p(3))']) {
  const c = prolog.open(P, { compile: small }).compile(goal), e = engines.mid(c.program, c.at.end);
  console.log(`\n?- ${goal}.`);
  for (const _ of solutions(c, e)) { contents(c, e); show(c, e); break; }
  e.close();
}
console.log();
for (const goal of ['p(X), retractall(p(_))', 'p(X), assertz(p(9))', 'retract(p(X)), retract(p(3)), findall(Y, p(Y), L)', 'p(X), assertz(p(4)), p(Y), retract(p(2)), retract(p(4))'])
  console.log(`?- ${goal}.   ${prolog.open(P, { engine: 'mid', plan: false, compile: small }).query(goal).all(20).map(String).join(' ; ')}`);
