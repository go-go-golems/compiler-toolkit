// The app as RISC-V code on the emulator: random programs with a collection at every call, some limits, and the cycles of
// the ESP32-P4's model before and after. Only by hand, never in npm test.
//   node --conditions=ctk-source --stack-size=4000 scripts/10-rv32.ts
import * as base from '../sources/versions/before/index.ts';
import { rv32Model as baseModel } from '../sources/versions/before/rv32.ts';
import * as proto from '../../../../../../apps/prolog/src/index.ts';
import { rv32, rv32Model } from '../../../../../../apps/prolog/src/rv32.ts';
import { compare, compareGoals } from '../../../../../../apps/prolog/test/random.ts';
import { load } from '../../../../../../apps/prolog/test/reference.ts';
import { PROGRAMS } from '../../../../../../apps/prolog/bench/programs.mjs';

(proto.engines as any).rv32 = rv32;
const plain = compare('rv32' as any, 301, 40, { collect: 'stress' }), goals = compareGoals('rv32', 302, 40, { collect: 'stress' });
console.log(`a collection at every call: ${plain.compared} of 40 programs with clauses and ${goals.compared} of 40 with goals as terms agree (${goals.answers} answers, ${goals.errors} errors)\n`);

const small = { heapBytes: 1 << 20, envBytes: 1 << 18, choiceBytes: 1 << 18, sideBytes: 1 << 18 };
const run = (p: string, q: string) => { const { clauses, goals } = load(p, q), c = proto.compile(clauses.map(({ head, body }) => ({ head, body })), goals, small); proto.optimize(c); const e = rv32(c.program, c.at.end); let out: string; try { out = proto.answers(c, e, 1).length ? 'yes' : 'no'; } catch (x) { out = x instanceof proto.Uncaught ? 'error ' + proto.writeq(x.term) : (x as Error).message; } return `${out} (${e.memory().getInt32(c.at.collections, true)} collections)`; };
console.log('a loop that makes garbage:', run('build(0, []) :- !. build(N, [N|T]) :- M is N - 1, build(M, T). trash(0) :- !. trash(N) :- build(100, _), M is N - 1, trash(M).', 'trash(500).'));
console.log('a full heap:', run('grow(L) :- grow([a|L]).', 'catch(grow([]), error(resource_error(memory), _), true).'));

console.log('\n| Program | Cycles before | Now | | Bytes of code before | Now |\n|---|---:|---:|---:|---:|---:|');
for (const name of ['nrev', 'qsort', 'deriv', 'primes']) {
  const { p, q } = (PROGRAMS as any)[name], { clauses, goals } = load(p, q), plain = clauses.map(({ head, body }) => ({ head, body }));
  const [old, now] = ([[base, baseModel, { heapBytes: 1 << 20, envBytes: 1 << 18, choiceBytes: 1 << 18, trailBytes: 1 << 18 }], [proto, rv32Model, small]] as [any, any, object][]).map(([m, model, o]) => {
    const c = m.compile(plain, goals, o); m.optimize(c);
    const e = model(c.program); let cycles = 0;
    for (let i = 0; i < 3; i++) { const t = e.cycles(); e.start(); cycles = Math.round(e.cycles() - t); }     // the third run: the caches are filled
    return { cycles, bytes: e.codeBytes };
  });
  console.log(`| ${name} | ${old.cycles} | ${now.cycles} | ${(now.cycles / old.cycles).toFixed(3)} | ${old.bytes} | ${now.bytes} |`);
}
