// Long loops with 64 KB of room for environments, choice points and the trail: how far each one gets, and which area is full.
import { answers, engines } from '../apps/prolog/src/index.ts';
import { build, read } from './solve.ts';
const { Prolog } = globalThis as any;
const base = await import('../apps/prolog-base/src/index.ts');
const options = { heapBytes: 256 << 20, envBytes: 1 << 17, choiceBytes: 1 << 17, trailBytes: 1 << 16 };
const conj = (t: any): any[] => t.type === 'cmp' && t.name === ',' ? t.args.flatMap(conj) : [t];
for (const [p, both] of [
  ['loop(0) :- !. loop(N) :- M is N - 1, G = loop(M), call(G).', false],
  ['loop(0) :- !. loop(N) :- M is N - 1, G = (N > 0 -> true ; fail), call(G), call(loop, M).', false],
  ['loop(0) :- !. loop(N) :- M is N - 1, G = (N < 0), \\+ G, once((G ; true)), loop(M).', false],
  ['p(1). p(2). p(3). loop(0) :- !. loop(N) :- ( p(X), X > 1, ! ; true ), M is N - 1, loop(M).', false],
  ['p(1). p(2). p(3). loop(0) :- !. loop(N) :- ( p(X), X > 1 -> true ; true ), M is N - 1, loop(M).', true],
  ['p(1). p(2). p(3). q(X) :- p(X), X > 1, !. loop(0) :- !. loop(N) :- q(_), M is N - 1, loop(M).', true],
] as [string, boolean][]) {
  const run = (make: () => any, eng: any) => { const out = []; for (const n of [1000, 10000, 100000, 1000000]) { const c = make.call(null, n), e = eng.wasm(c.program, c.at.end); let r = 'yes'; try { r = e.start() === 1 ? 'yes' : 'no'; } catch (x) { r = (x as Error).message.slice(0, 30); } out.push(`${n}: ${r}`); e.close(); if (r !== 'yes') break; } return out.join(', '); };
  console.log(p, '\n   prototype', run((n: number) => build(p, `loop(${n})`, { opt: true, options }), engines));
  if (both) console.log('   main     ', run((n: number) => { const c = base.compile(read(p).clauses, conj(new Prolog.Reader(`loop(${n})`).query().term), options); base.optimize(c); return c; }, base.engines));
}
