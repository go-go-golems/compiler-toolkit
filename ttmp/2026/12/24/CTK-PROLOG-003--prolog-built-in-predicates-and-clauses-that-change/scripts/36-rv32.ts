// Clauses that change on the RV32 emulator: a few goals against the interpreter, a loop, and random programs. By hand only.
//   node --conditions=ctk-source --stack-size=4000 36-rv32.ts [PROGRAMS]
import { answers, engines, optimize, prolog } from '../../../../../../apps/prolog/src/index.ts';
import { text } from '../../../../../../apps/prolog/test/reference.ts';
import { rv32, rv32Model } from '../../../../../../apps/prolog/src/rv32.ts';
import { compareChanges } from '../../../../../../apps/prolog/test/random.ts';
import { contents } from '../../../../../../apps/prolog/test/store.ts';

const small = { heapBytes: 1 << 20, envBytes: 1 << 18, choiceBytes: 1 << 18, sideBytes: 1 << 18, storeBytes: 1 << 16 };
const P = `:- dynamic(p/1).  p(1).  p(2).  p(3).  :- dynamic(c/1).  c(0).
  step :- retract(c(M)), !, N is M + 1, assertz(c(N)).  loop(0) :- !.  loop(N) :- step, M is N - 1, loop(M).`;
for (const goal of ['p(X), assertz(p(4)), p(Y), retract(p(2)), retract(p(4))', 'retract(p(X)), retract(p(3)), fail ; findall(X, p(X), L)', 'findall(X, retract(p(X)), L), assertz((p(Y) :- Y = 5, !)), p(Z)', 'catch(assertz((foo :- 4)), E, true)', 'loop(20000), c(X)']) {
  const [a, b] = [engines.mid, rv32].map(engine => { const c = prolog.open(P, { compile: small }).compile(goal); optimize(c); const e = engine(c.program, c.at.end), out = answers(c, e).map(v => text(v)).join(' ; '); contents(c, e); e.close(); return out; });
  console.log(a === b ? 'the same ' : 'DIFFERENT', goal, ' ', b);
}
const c = prolog.open(P, { compile: small }).compile('loop(1000)'); optimize(c);
const e = rv32Model(c.program); let cycles = 0;
for (let i = 0; i < 3; i++) { const t = e.cycles(); e.start(); cycles = e.cycles() - t; }
console.log(`a change (retract/1 and assertz/1): ${Math.round(cycles / 1000)} cycles, ${e.codeBytes} bytes of code`);
(engines as Record<string, unknown>)['rv32'] = rv32;
const { waiting, ...r } = compareChanges('rv32', 900, Number(process.argv[2] ?? 20));
console.log(JSON.stringify({ ...r, waiting }));
